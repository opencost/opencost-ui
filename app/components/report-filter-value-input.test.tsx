import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ReportFilterValueInput from "./report-filter-value-input";

vi.mock("~/services/report-filter-autocomplete", () => ({
  supportsReportFilterAutocomplete: () => true,
  fetchReportFilterAutocomplete: async () => ["prod", "prod-eu"],
}));

function setup() {
  const onChange = vi.fn();
  const parentKeyDown = vi.fn();
  render(
    <div onKeyDown={parentKeyDown}>
      <ReportFilterValueInput
        layer="allocation"
        window="7d"
        field="namespace"
        value=""
        filters={[]}
        filterIndex={0}
        onChange={onChange}
      />
    </div>,
  );
  return { input: screen.getByRole("textbox"), onChange, parentKeyDown };
}

describe("ReportFilterValueInput", () => {
  it("dismisses suggestions without committing the draft or dismissing the parent", async () => {
    const user = userEvent.setup();
    const { input, onChange, parentKeyDown } = setup();
    await user.type(input, "pro");
    await screen.findByRole("option", { name: "prod" });
    parentKeyDown.mockClear();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveFocus();
    expect(input).toHaveValue("pro");
    expect(onChange).not.toHaveBeenCalled();
    expect(parentKeyDown).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");
    expect(parentKeyDown).toHaveBeenCalledTimes(1);
    await user.keyboard("d");
    expect(input).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    await user.tab();
    expect(onChange).toHaveBeenCalledWith("prod");
  });

  it("leaves an IME Escape alone and allows dismissal while suggestions are loading", async () => {
    const user = userEvent.setup();
    const { input } = setup();
    await user.click(input);
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
