import { describe, expect, it } from "vitest";
import {
  buildUtcRangeFromDateInputs,
  legacyReportWindowToUtcRange,
  parseReportWindowRange,
  toUtcDateInputValue,
} from "./report-window-range";

describe("buildUtcRangeFromDateInputs", () => {
  it("builds inclusive UTC timestamps for valid YYYY-MM-DD bounds", () => {
    expect(buildUtcRangeFromDateInputs("2026-05-01", "2026-05-10")).toBe(
      "2026-05-01T00:00:00Z,2026-05-10T23:59:59Z",
    );
  });

  it("allows single-day ranges where start equals end", () => {
    expect(buildUtcRangeFromDateInputs("2026-05-10", "2026-05-10")).toBe(
      "2026-05-10T00:00:00Z,2026-05-10T23:59:59Z",
    );
  });

  it("allows Feb 29 in a leap year", () => {
    expect(buildUtcRangeFromDateInputs("2024-02-29", "2024-02-29")).toBe(
      "2024-02-29T00:00:00Z,2024-02-29T23:59:59Z",
    );
  });

  it("returns null when the start date is after the end date", () => {
    expect(buildUtcRangeFromDateInputs("2026-05-10", "2026-05-01")).toBeNull();
  });

  it("returns null when either date input is cleared or malformed", () => {
    expect(buildUtcRangeFromDateInputs("", "2026-05-10")).toBeNull();
    expect(buildUtcRangeFromDateInputs("2026-05-01", "")).toBeNull();
    expect(buildUtcRangeFromDateInputs("2026-05", "2026-05-10")).toBeNull();
    expect(buildUtcRangeFromDateInputs("2026-5-1", "2026-05-10")).toBeNull();
    expect(buildUtcRangeFromDateInputs("not-a-date", "2026-05-10")).toBeNull();
  });

  it("returns null for non-existent calendar dates instead of overflowing", () => {
    expect(buildUtcRangeFromDateInputs("2026-02-31", "2026-03-05")).toBeNull();
    expect(buildUtcRangeFromDateInputs("2026-02-29", "2026-03-05")).toBeNull();
    expect(buildUtcRangeFromDateInputs("2026-04-01", "2026-04-31")).toBeNull();
    expect(buildUtcRangeFromDateInputs("2026-13-01", "2026-13-05")).toBeNull();
    expect(buildUtcRangeFromDateInputs("2026-00-10", "2026-01-10")).toBeNull();
    expect(buildUtcRangeFromDateInputs("2026-01-00", "2026-01-10")).toBeNull();
  });
});

describe("parseReportWindowRange and toUtcDateInputValue", () => {
  it("round-trips built custom ranges back into UTC date input values", () => {
    const window = buildUtcRangeFromDateInputs("2026-05-01", "2026-05-10")!;
    const parsed = parseReportWindowRange(window);
    expect(parsed).not.toBeNull();
    expect(toUtcDateInputValue(parsed!.start)).toBe("2026-05-01");
    expect(toUtcDateInputValue(parsed!.end)).toBe("2026-05-10");
  });

  it("returns null for shorthand preset strings or invalid ranges", () => {
    expect(parseReportWindowRange("7d")).toBeNull();
    expect(parseReportWindowRange("invalid")).toBeNull();
    expect(legacyReportWindowToUtcRange("2026-05-01T00:00:00Z,2026-05-10T23:59:59Z")).toBeNull();
  });
});
