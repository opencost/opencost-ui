import { describe, expect, it } from "vitest";
import { appAssetPath, appPath } from "./path";

describe("application paths", () => {
  it("builds asset paths from the configured base", () => {
    expect(appAssetPath("logo.png")).toBe(
      `${import.meta.env.BASE_URL || "/"}logo.png`.replace(/\/\/logo/, "/logo"),
    );
  });

  it("normalizes a nested application path", () => {
    expect(appPath("dashboards")).toBe(
      `${import.meta.env.BASE_URL || "/"}`.replace(/\/+$/, "/") + "dashboards",
    );
  });
});
