import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import {
  installStrictApiFixtures,
  type ApiMockOptions,
  type RecordedApiRequest,
} from "./api-fixtures";

export interface OpenCostFixtures {
  api: {
    requests: RecordedApiRequest[];
    unhandled: string[];
    clear: () => void;
    install: (options?: ApiMockOptions) => Promise<{
      requests: RecordedApiRequest[];
      unhandled: string[];
    }>;
    /** Install strict fixtures on any manually created page/context so its unhandled requests are asserted on teardown (R20). */
    trackPage: (
      extraPage: Page,
      options?: ApiMockOptions,
    ) => Promise<{ requests: RecordedApiRequest[]; unhandled: string[] }>;
  };
  skipTutorialSeed: boolean;
  /** Optional ISO timestamp to freeze browser Date before page startup (R09). */
  fixedNow: string | null;
}

/**
 * Engine-compatible clipboard capture (R19):
 * Uses native clipboard permissions on Chromium, and a navigator.clipboard.writeText
 * capture shim on Firefox/WebKit where Playwright rejects clipboard-read permission.
 */
export async function setupClipboardCapture(
  context: BrowserContext,
  page: Page,
  browserName: string,
): Promise<void> {
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    return;
  }
  await page.addInitScript(() => {
    (window as unknown as { __capturedClipboard?: string }).__capturedClipboard = "";
    const orig = navigator.clipboard?.writeText?.bind(navigator.clipboard);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { __capturedClipboard?: string }).__capturedClipboard = text;
          if (orig) {
            try {
              await orig(text);
            } catch {
              // Ignore headless permission rejection after capturing text
            }
          }
        },
        readText: async () =>
          (window as unknown as { __capturedClipboard?: string }).__capturedClipboard ?? "",
      },
    });
  });
}

export async function readCapturedClipboard(
  page: Page,
  browserName: string,
): Promise<string> {
  if (browserName === "chromium") {
    return page.evaluate(() => navigator.clipboard.readText());
  }
  return page.evaluate(
    () => (window as unknown as { __capturedClipboard?: string }).__capturedClipboard ?? "",
  );
}

export const test = base.extend<OpenCostFixtures>({
  skipTutorialSeed: [false, { option: true }],
  fixedNow: [null, { option: true }],

  api: [
    async ({ page, skipTutorialSeed, fixedNow }, use, testInfo) => {
      if (fixedNow) {
        await page.clock.install({ time: new Date(fixedNow) });
      }
      if (!skipTutorialSeed) {
        await page.addInitScript(() => {
          window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
        });
      }

      let state = await installStrictApiFixtures(page);
      const trackedStates: Array<{ requests: RecordedApiRequest[]; unhandled: string[] }> = [];

      await use({
        get requests() {
          return state.requests;
        },
        get unhandled() {
          return [
            ...state.unhandled,
            ...trackedStates.flatMap((s) => s.unhandled),
          ];
        },
        clear() {
          state.requests.length = 0;
        },
        async install(options?: ApiMockOptions) {
          // R20: Preserve prior state's unhandled violations and requests instead of discarding them
          trackedStates.push(state);
          await page.unroute("**/*");
          state = await installStrictApiFixtures(page, options);
          return state;
        },
        async trackPage(extraPage: Page, options?: ApiMockOptions) {
          const extraState = await installStrictApiFixtures(extraPage, options);
          trackedStates.push(extraState);
          return extraState;
        },
      });

      const allUnhandled = [
        ...state.unhandled,
        ...trackedStates.flatMap((s) => s.unhandled),
      ];
      const allRequests = [
        ...trackedStates.flatMap((s) => s.requests),
        ...state.requests,
      ];

      if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach("api-requests.json", {
          body: JSON.stringify(
            {
              testTitle: testInfo.title,
              project: testInfo.project.name,
              unhandled: allUnhandled,
              requests: allRequests,
            },
            null,
            2,
          ),
          contentType: "application/json",
        });
      }

      expect(
        allUnhandled,
        `Unexpected unhandled API or third-party requests: ${allUnhandled.join("; ")}`,
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
