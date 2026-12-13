import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsProvider, useSettings } from "./settings-context";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: ST-01, ST-02, ST-03, ST-05 Settings currency persistence,
// hydration, malformed storage fallback, and storage write error tolerance.
describe("SettingsProvider", () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to USD, saves currency to storage, and hydrates saved preference", () => {
    const { result } = renderHook(() => useSettings(), {
      wrapper: SettingsProvider,
    });
    expect(result.current.defaultCurrency).toBe("USD");

    act(() => {
      result.current.setDefaultCurrency("EUR");
    });
    expect(result.current.defaultCurrency).toBe("EUR");
    expect(JSON.parse(storage.getItem("opencost-settings-v1")!)).toEqual({
      defaultCurrency: "EUR",
    });

    const { result: hydrated } = renderHook(() => useSettings(), {
      wrapper: SettingsProvider,
    });
    expect(hydrated.current.defaultCurrency).toBe("EUR");
  });

  it("recovers to USD on invalid JSON or non-object storage and throws outside provider", async () => {
    storage.setItem("opencost-settings-v1", "{bad");
    const { result: badJson } = renderHook(() => useSettings(), {
      wrapper: SettingsProvider,
    });
    expect(badJson.current.defaultCurrency).toBe("USD");

    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
    });
    const { result: writeFail } = renderHook(() => useSettings(), {
      wrapper: SettingsProvider,
    });
    act(() => {
      writeFail.current.setDefaultCurrency("GBP");
    });
    expect(writeFail.current.defaultCurrency).toBe("GBP");

    expect(() => renderHook(() => useSettings())).toThrow(
      "useSettings must be used within SettingsProvider",
    );

    // Non-object JSON and empty currency string fall back to USD
    storage.setItem("opencost-settings-v1", "null");
    vi.stubGlobal("localStorage", storage);
    const { result: nullVal } = renderHook(() => useSettings(), {
      wrapper: SettingsProvider,
    });
    expect(nullVal.current.defaultCurrency).toBe("USD");

    // R24: When window is unavailable during saveToStorage, state updates in memory
    // while localStorage.setItem is NOT called (removing the typeof-window guard fails this).
    const setItemSpy = vi.spyOn(storage, "setItem");
    setItemSpy.mockClear();
    const realWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      get: () =>
        new Error().stack?.split("\n")[2]?.includes("settings-context.tsx")
          ? undefined
          : realWindow,
    });
    try {
      act(() => {
        nullVal.current.setDefaultCurrency("JPY");
      });
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        writable: true,
        value: realWindow,
      });
    }
    expect(nullVal.current.defaultCurrency).toBe("JPY");
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(storage.getItem("opencost-settings-v1")).toBe("null");
  });
});
