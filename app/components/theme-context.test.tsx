import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  THEME_STORAGE_KEY,
  ThemeProvider,
  useAppTheme,
} from "./theme-context";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: SH-07 theme default, toggling, DOM class/attribute updates,
// persistence, and invalid stored value recovery.
describe("ThemeProvider", () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
    document.documentElement.removeAttribute("data-carbon-theme");
    document.documentElement.className = "";
    document.body.removeAttribute("data-carbon-theme");
    document.body.className = "";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to white, toggles to g100 and back, and persists to document and localStorage", () => {
    const { result } = renderHook(() => useAppTheme(), {
      wrapper: ThemeProvider,
    });
    expect(result.current.theme).toBe("white");
    expect(document.documentElement.getAttribute("data-carbon-theme")).toBe("white");
    expect(document.body.classList.contains("cds--white")).toBe(true);

    act(() => {
      result.current.toggleTheme();
    });
    expect(result.current.theme).toBe("g100");
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("g100");
    expect(document.documentElement.getAttribute("data-carbon-theme")).toBe("g100");
    expect(document.documentElement.style.colorScheme).toBe("dark");

    act(() => {
      result.current.toggleTheme();
    });
    expect(result.current.theme).toBe("white");
  });

  it("hydrates valid stored theme, ignores corrupt stored values, and throws outside provider", () => {
    storage.setItem(THEME_STORAGE_KEY, "g100");
    const { result } = renderHook(() => useAppTheme(), {
      wrapper: ThemeProvider,
    });
    expect(result.current.theme).toBe("g100");

    document.documentElement.removeAttribute("data-carbon-theme");
    storage.setItem(THEME_STORAGE_KEY, "neon-purple");
    const { result: invalid } = renderHook(() => useAppTheme(), {
      wrapper: ThemeProvider,
    });
    expect(invalid.current.theme).toBe("white");

    expect(() => renderHook(() => useAppTheme())).toThrow(
      "useAppTheme must be used within ThemeProvider",
    );
  });

  it("reads document attribute, tolerates storage read/write errors, and handles missing window/document", async () => {
    document.documentElement.setAttribute("data-carbon-theme", "g100");
    const { result: fromDom } = renderHook(() => useAppTheme(), {
      wrapper: ThemeProvider,
    });
    expect(fromDom.current.theme).toBe("g100");

    document.documentElement.removeAttribute("data-carbon-theme");
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("Denied");
      },
      setItem: () => {
        throw new Error("Quota");
      },
    });
    const { result: brokenStorage } = renderHook(() => useAppTheme(), {
      wrapper: ThemeProvider,
    });
    expect(brokenStorage.current.theme).toBe("white");
    act(() => {
      brokenStorage.current.setTheme("g100");
    });
    expect(brokenStorage.current.theme).toBe("g100");

    const { renderToString } = await import("react-dom/server");
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);
    const ssrHtml = renderToString(
      <ThemeProvider>
        <span>ssr</span>
      </ThemeProvider>,
    );
    expect(ssrHtml).toContain("ssr");
  });
});
