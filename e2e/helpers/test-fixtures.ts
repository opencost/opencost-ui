import { test as base, expect } from "@playwright/test";
import {
  installStrictApiFixtures,
  type ApiMockOptions,
  type RecordedApiRequest,
} from "./api-fixtures";

export interface OpenCostFixtures {
  api: {
    requests: RecordedApiRequest[];
    unhandled: string[];
    install: (options?: ApiMockOptions) => Promise<{
      requests: RecordedApiRequest[];
      unhandled: string[];
    }>;
  };
  skipTutorialSeed: boolean;
}

export const test = base.extend<OpenCostFixtures>({
  skipTutorialSeed: [false, { option: true }],

  api: [
    async ({ page, skipTutorialSeed }, use, testInfo) => {
      if (!skipTutorialSeed) {
        await page.addInitScript(() => {
          window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
        });
      }

      let state = await installStrictApiFixtures(page);

      await use({
        get requests() {
          return state.requests;
        },
        get unhandled() {
          return state.unhandled;
        },
        async install(options?: ApiMockOptions) {
          await page.unroute("**/*");
          state = await installStrictApiFixtures(page, options);
          return state;
        },
      });

      if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach("api-requests.json", {
          body: JSON.stringify(
            {
              testTitle: testInfo.title,
              project: testInfo.project.name,
              unhandled: state.unhandled,
              requests: state.requests,
            },
            null,
            2,
          ),
          contentType: "application/json",
        });
      }

      expect(
        state.unhandled,
        `Unexpected unhandled API or third-party requests: ${state.unhandled.join("; ")}`,
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
