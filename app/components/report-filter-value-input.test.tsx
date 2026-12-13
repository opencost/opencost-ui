import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReportFilterValueInput from "./report-filter-value-input";
import * as autocomplete from "~/services/report-filter-autocomplete";

// Intent: AL-07, AS-10, CL-14 debounced autocomplete suggestions,
// click-to-select, error/empty states, blur commit, and manual-only fields.
describe("ReportFilterValueInput", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("loads debounced suggestions on focus/type, selects an option, and handles error/empty states", async () => {
    const fetchSpy = vi
      .spyOn(autocomplete, "fetchReportFilterAutocomplete")
      .mockResolvedValueOnce(["apps", "batch"])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("Autocomplete 500"));

    const onChange = vi.fn();
    render(
      <ReportFilterValueInput
        layer="allocation"
        window="7d"
        field="namespace"
        value=""
        filters={[{ property: "namespace", value: "" }]}
        filterIndex={0}
        onChange={onChange}
      />,
    );

    const input = screen.getByPlaceholderText("Value");
    fireEvent.focus(input);
    await act(async () => {
      vi.advanceTimersByTime(450);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "apps" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "apps" }));
    expect(onChange).toHaveBeenCalledWith("apps");

    // Empty matches
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "zzz" } });
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByText("No matches")).toBeInTheDocument();

    // Error state
    fireEvent.change(input, { target: { value: "err" } });
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByText("Autocomplete 500")).toBeInTheDocument();

    // Blur commits manual text
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith("err");
  });

  it("commits manual text on blur without autocomplete for unsupported layers", () => {
    const fetchSpy = vi.spyOn(autocomplete, "fetchReportFilterAutocomplete");
    const onChange = vi.fn();

    render(
      <ReportFilterValueInput
        layer="externalCost"
        window="7d"
        field="domain"
        value=""
        filters={[{ property: "domain", value: "" }]}
        filterIndex={0}
        onChange={onChange}
      />,
    );

    const input = screen.getByPlaceholderText("Value");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "datadog" } });
    fireEvent.blur(input);

    expect(onChange).toHaveBeenCalledWith("datadog");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
