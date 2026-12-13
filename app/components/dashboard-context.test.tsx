import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DashboardProvider,
  getDefaultDashboard,
  timeAgo,
  useDashboard,
  type Dashboard,
} from "./dashboard-context";
import { createMemoryStorage } from "~/test/memory-storage";

describe("default AI Inference Costs dashboard", () => {
  beforeEach(() => {
    // Node's experimental localStorage shadows jsdom's when run without
    // --localstorage-file, so stub an empty store.
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("has a full-width cost chart above two half-width widgets", () => {
    const { result } = renderHook(() => useDashboard(), {
      wrapper: DashboardProvider,
    });
    const dashboard = result.current.dashboards.find(
      (d) => d.name === "AI Inference Costs",
    );

    expect(dashboard).toBeDefined();
    expect(
      dashboard!.widgets.map(({ type, gridSize }) => ({ type, gridSize })),
    ).toEqual([
      { type: "inference-cost-chart", gridSize: "4" },
      { type: "inference-cost-per-million", gridSize: "2" },
      { type: "inference-idle-ranking", gridSize: "2" },
    ]);
  });
});

// Intent: DB-01, DB-06, DB-07, DB-15 dashboard persistence, default resolution,
// deep-clone duplication, storage hydration/fallback, and relative time formatting.
describe("DashboardProvider and helpers", () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("formats relative timestamps across minutes, hours, days, and months", () => {
    vi.useFakeTimers();
    const now = new Date("2026-12-12T12:00:00Z");
    vi.setSystemTime(now);

    expect(timeAgo("2026-12-12T11:59:30Z")).toBe("just now");
    expect(timeAgo("2026-12-12T11:45:00Z")).toBe("15m ago");
    expect(timeAgo("2026-12-12T09:00:00Z")).toBe("3h ago");
    expect(timeAgo("2026-12-07T12:00:00Z")).toBe("5d ago");
    expect(timeAgo("2026-09-12T12:00:00Z")).toBe("3mo ago");
  });

  it("resolves default dashboard by starred, then default tag, then ID 1, then first", () => {
    const base = (overrides: Partial<Dashboard>): Dashboard => ({
      id: "x",
      name: "X",
      description: "",
      widgets: [],
      tags: [],
      starred: false,
      updatedAt: "2026-12-01T00:00:00Z",
      owner: "You",
      ...overrides,
    });

    expect(getDefaultDashboard([])).toBeUndefined();
    expect(
      getDefaultDashboard([
        base({ id: "2", tags: ["default"] }),
        base({ id: "3", starred: true }),
      ])?.id,
    ).toBe("3");
    expect(
      getDefaultDashboard([
        base({ id: "1" }),
        base({ id: "2", tags: ["Default"] }),
      ])?.id,
    ).toBe("2");
    expect(
      getDefaultDashboard([base({ id: "9" }), base({ id: "1" })])?.id,
    ).toBe("1");
    expect(getDefaultDashboard([base({ id: "9" })])?.id).toBe("9");
  });

  it("supports create, deep-clone duplicate stripping default tag, update, and delete with storage persistence", () => {
    const { result } = renderHook(() => useDashboard(), {
      wrapper: DashboardProvider,
    });

    const initialCount = result.current.dashboards.length;
    expect(initialCount).toBe(5);

    act(() => {
      result.current.createDashboard({
        id: "custom-1",
        name: "FinOps Board",
        description: "desc",
        widgets: [{ id: "w1", type: "summary-cards", title: "Summary", gridSize: "4" }],
        tags: ["finops"],
        starred: false,
        createdAt: "2026-12-10T00:00:00Z",
        updatedAt: "2026-12-10T00:00:00Z",
        owner: "You",
      });
    });
    expect(result.current.dashboards).toHaveLength(6);

    act(() => {
      result.current.duplicateDashboard("1");
    });
    const copy = result.current.dashboards.find((d) => d.name === "Copy of Home")!;
    expect(copy).toBeDefined();
    const copyId = copy.id;
    expect(copy.name).toBe("Copy of Home");
    expect(copy.starred).toBe(false);
    expect(copy.tags).not.toContain("default");
    expect(copy.widgets[0].id).not.toBe("1");

    // Non-existent id returns null
    let missingCopy: string | null = "not-null";
    act(() => {
      missingCopy = result.current.duplicateDashboard("missing-id");
    });
    expect(missingCopy).toBeNull();

    act(() => {
      result.current.updateDashboard("custom-1", { name: "Renamed Board" });
    });
    expect(
      result.current.dashboards.find((d) => d.id === "custom-1")?.name,
    ).toBe("Renamed Board");

    act(() => {
      result.current.deleteDashboard("custom-1");
    });
    expect(
      result.current.dashboards.find((d) => d.id === "custom-1"),
    ).toBeUndefined();

    const persisted = JSON.parse(storage.getItem("opencost-dashboards-v2")!) as Dashboard[];
    expect(persisted.some((d) => d.id === copyId)).toBe(true);
  });

  it("hydrates legacy records without createdAt and falls back on corrupt JSON", () => {
    storage.setItem(
      "opencost-dashboards-v2",
      JSON.stringify([
        {
          id: "legacy-1",
          name: "Legacy",
          description: "",
          widgets: [],
          tags: [],
          starred: false,
          updatedAt: "2026-11-01T00:00:00Z",
          owner: "You",
        },
      ]),
    );
    const { result } = renderHook(() => useDashboard(), {
      wrapper: DashboardProvider,
    });
    expect(result.current.dashboards).toHaveLength(1);
    expect(result.current.dashboards[0].createdAt).toBe("2026-11-01T00:00:00Z");

    storage.setItem("opencost-dashboards-v2", "{bad json");
    const { result: fallback } = renderHook(() => useDashboard(), {
      wrapper: DashboardProvider,
    });
    expect(fallback.current.dashboards).toHaveLength(5);
  });

  it("throws when useDashboard is called outside DashboardProvider", () => {
    expect(() => renderHook(() => useDashboard())).toThrow(
      "useDashboard must be used within DashboardProvider",
    );
  });
});
