import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  REPORT_WINDOW_PRESETS,
  buildUtcRangeFromDateInputs,
  buildWindowParam,
  detectReportWindowPresetId,
  formatUtcInstant,
  getLastNDaysUtcInclusive,
  getTodayUtcRange,
  getYesterdayUtcRange,
  legacyReportWindowToUtcRange,
  parseReportWindowRange,
  toUtcDateInputValue,
} from "./report-window-range";

// Intent: RP-18 UTC date range serialization, leap-day/DST boundaries,
// and legacy shorthand normalization.
describe("report-window-range", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-09T04:30:15.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("formats UTC instants and builds comma-separated window params", () => {
    const start = new Date(Date.UTC(2024, 1, 29, 0, 0, 0));
    const end = new Date(Date.UTC(2024, 1, 29, 23, 59, 59));
    expect(formatUtcInstant(start)).toBe("2024-02-29T00:00:00Z");
    expect(buildWindowParam(start, end)).toBe(
      "2024-02-29T00:00:00Z,2024-02-29T23:59:59Z",
    );
    expect(toUtcDateInputValue(start)).toBe("2024-02-29");
  });

  it("computes Today, Yesterday, and Last N days inclusive in UTC across DST transition", () => {
    // 2026-03-08 is US spring-forward DST; UTC bounds must stay 00:00:00Z..23:59:59Z.
    expect(getTodayUtcRange()).toBe(
      "2026-03-09T00:00:00Z,2026-03-09T23:59:59Z",
    );
    expect(getYesterdayUtcRange()).toBe(
      "2026-03-08T00:00:00Z,2026-03-08T23:59:59Z",
    );
    expect(getLastNDaysUtcInclusive(7)).toBe(
      "2026-03-03T00:00:00Z,2026-03-09T23:59:59Z",
    );
    expect(getLastNDaysUtcInclusive(14)).toBe(
      "2026-02-24T00:00:00Z,2026-03-09T23:59:59Z",
    );
    expect(getLastNDaysUtcInclusive(30)).toBe(
      "2026-02-08T00:00:00Z,2026-03-09T23:59:59Z",
    );
  });

  it("handles leap year rollover for Yesterday on March 1", () => {
    vi.setSystemTime(new Date("2024-03-01T01:00:00.000Z"));
    expect(getYesterdayUtcRange()).toBe(
      "2024-02-29T00:00:00Z,2024-02-29T23:59:59Z",
    );
  });

  it("detects each named preset and falls back to custom for non-matching or shorthand values", () => {
    for (const preset of REPORT_WINDOW_PRESETS) {
      expect(detectReportWindowPresetId(preset.build())).toBe(preset.id);
    }
    expect(detectReportWindowPresetId("7d")).toBe("custom");
    expect(
      detectReportWindowPresetId(
        "2026-01-01T00:00:00Z,2026-01-05T23:59:59Z",
      ),
    ).toBe("custom");
  });

  it("normalizes legacy shorthand windows and returns null for custom or unknown strings", () => {
    expect(legacyReportWindowToUtcRange("today")).toBe(
      "2026-03-09T00:00:00Z,2026-03-09T23:59:59Z",
    );
    expect(legacyReportWindowToUtcRange("yesterday")).toBe(
      "2026-03-08T00:00:00Z,2026-03-08T23:59:59Z",
    );
    expect(legacyReportWindowToUtcRange("24h")).toBe(
      "2026-03-08T04:30:15Z,2026-03-09T04:30:15Z",
    );
    expect(legacyReportWindowToUtcRange("48h")).toBe(
      "2026-03-07T04:30:15Z,2026-03-09T04:30:15Z",
    );
    expect(legacyReportWindowToUtcRange("7d")).toBe(
      "2026-03-03T00:00:00Z,2026-03-09T23:59:59Z",
    );
    expect(legacyReportWindowToUtcRange("14d")).toBe(
      "2026-02-24T00:00:00Z,2026-03-09T23:59:59Z",
    );
    expect(
      legacyReportWindowToUtcRange(
        "2026-03-01T00:00:00Z,2026-03-02T23:59:59Z",
      ),
    ).toBeNull();
    expect(legacyReportWindowToUtcRange("quarter")).toBeNull();
  });

  it("parses valid custom windows and rejects invalid or malformed inputs", () => {
    const parsed = parseReportWindowRange(
      "2026-03-01T00:00:00Z,2026-03-05T23:59:59Z",
    );
    expect(parsed?.start.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(parsed?.end.toISOString()).toBe("2026-03-05T23:59:59.000Z");

    expect(parseReportWindowRange("7d")).toBeNull();
    expect(
      parseReportWindowRange(
        "2026-03-01T00:00:00Z,2026-03-05T23:59:59Z,extra",
      ),
    ).toBeNull();
    expect(
      parseReportWindowRange(
        "2026-99-99T00:00:00Z,2026-03-05T23:59:59Z",
      ),
    ).toBeNull();
  });

  it("builds UTC ranges from YYYY-MM-DD inputs and rejects reversed or malformed dates", () => {
    expect(buildUtcRangeFromDateInputs("2024-02-29", "2024-02-29")).toBe(
      "2024-02-29T00:00:00Z,2024-02-29T23:59:59Z",
    );
    expect(buildUtcRangeFromDateInputs("2026-03-07", "2026-03-09")).toBe(
      "2026-03-07T00:00:00Z,2026-03-09T23:59:59Z",
    );
    expect(buildUtcRangeFromDateInputs("2026-03-10", "2026-03-09")).toBeNull();
    expect(buildUtcRangeFromDateInputs("not-a-date", "2026-03-09")).toBeNull();
  });
});
