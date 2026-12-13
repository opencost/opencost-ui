// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "~/test/memory-storage";

// Deterministic SSR environment test (R24): runs in Vitest's real Node environment
// where `typeof window === "undefined"` naturally (no Error.stack spoofing).
// Verifies that ReportProvider and SettingsProvider do not touch localStorage when
// window is unavailable, while still updating in-memory state cleanly.
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  let stateValue: unknown;
  let initialized = false;
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (!initialized) {
        stateValue = typeof initial === "function" ? (initial as () => unknown)() : initial;
        initialized = true;
      }
      const setState = (next: unknown) => {
        stateValue = typeof next === "function" ? (next as (p: unknown) => unknown)(stateValue) : next;
      };
      return [stateValue, setState];
    },
    useEffect: (fn: () => void) => {
      fn();
    },
  };
});

describe("SSR window-absent persistence guards (R24)", () => {
  it("SettingsProvider skips localStorage reads and writes when window is undefined", async () => {
    expect(typeof window).toBe("undefined");
    const storage = createMemoryStorage();
    const getSpy = vi.spyOn(storage, "getItem");
    const setSpy = vi.spyOn(storage, "setItem");
    vi.stubGlobal("localStorage", storage);

    vi.resetModules();
    const { SettingsProvider } = await import("./settings-context");
    const el = SettingsProvider({ children: null }) as {
      props: { value: { defaultCurrency: string; setDefaultCurrency: (c: string) => void } };
    };
    el.props.value.setDefaultCurrency("JPY");

    expect(getSpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(storage.getItem("opencost-settings-v1")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("ReportProvider skips localStorage reads and writes when window is undefined", async () => {
    expect(typeof window).toBe("undefined");
    const storage = createMemoryStorage();
    const getSpy = vi.spyOn(storage, "getItem");
    const setSpy = vi.spyOn(storage, "setItem");
    vi.stubGlobal("localStorage", storage);

    vi.resetModules();
    const { ReportProvider } = await import("./report-context");
    const el = ReportProvider({ children: null }) as {
      props: { value: { deleteReport: (id: string) => void } };
    };
    el.props.value.deleteReport("report-2");

    expect(getSpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(storage.getItem("opencost-reports-v1")).toBeNull();
    vi.unstubAllGlobals();
  });
});
