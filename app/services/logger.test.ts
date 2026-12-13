import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger, type LogLevel } from "./logger";

// Intent: modern runtime coverage for Logger level filtering and validation.
describe("services/logger", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("filters log calls above current level and warns on invalid level init/set", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const invalid = createLogger("bogus" as LogLevel);
    expect(invalid.getLogLevel()).toBe("log");
    expect(warnSpy).toHaveBeenCalledTimes(2);

    const logger = createLogger("warn");
    logger.debug("suppressed");
    logger.error("allowed");
    expect(debugSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith("allowed");

    logger.setLogLevel("debug");
    expect(logger.getLogLevel()).toBe("debug");
    logger.debug("now-allowed");
    expect(debugSpy).toHaveBeenCalledWith("now-allowed");

    logger.setLogLevel("nope" as LogLevel);
    expect(logger.getLogLevel()).toBe("debug");
  });
});
