import { describe, expect, it } from "vitest";
import { getMockData } from "./allocation-mock";

// Intent: modern runtime coverage for allocation-mock aggregate selection.
describe("services/allocation-mock", () => {
  it("returns expected mock sets for each aggregate key and defaults to namespace", () => {
    expect(getMockData("namespace").data[0].map((x) => x.name)).toContain("default");
    expect(getMockData("controllerKind").data[0].map((x) => x.name)).toContain("deployment");
    expect(getMockData("controller").data[0].map((x) => x.name)).toContain("nginx-deployment");
    expect(getMockData("pod").data[0].map((x) => x.name)).toContain("nginx-pod-1");
    expect(getMockData("container").data[0].map((x) => x.name)).toContain("nginx-container");
    expect(getMockData("unknown,extra").data[0].map((x) => x.name)).toContain("production");
  });
});
