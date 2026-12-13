import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  AllocationFiltersProvider,
  useAllocationFilters,
} from "./allocation-filters-context";

// Intent: DB-16, AW-02 shared vs standalone allocation filter state isolation.
describe("AllocationFiltersProvider", () => {
  it("shares state when useShared is true and isolates local state when false", () => {
    const { result: shared } = renderHook(
      () => ({
        a: useAllocationFilters(true),
        b: useAllocationFilters(true),
        local: useAllocationFilters(false),
      }),
      { wrapper: AllocationFiltersProvider },
    );

    act(() => {
      shared.current.a[1]((prev) => ({ ...prev, window: "14d" }));
    });
    expect(shared.current.b[0].window).toBe("14d");
    expect(shared.current.local[0].window).toBe("7d");

    act(() => {
      shared.current.a[1]({
        ...shared.current.a[0],
        aggregateBy: "cluster",
      });
    });
    expect(shared.current.b[0].aggregateBy).toBe("cluster");
  });
});
