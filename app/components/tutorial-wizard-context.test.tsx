import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TutorialWizardProvider,
  useTutorialWizard,
  useTutorialWizardOptional,
} from "./tutorial-wizard-context";
import { TUTORIAL_WIZARD_STORAGE_KEY } from "~/constants/tutorial-wizard";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: SH-05, SH-06 first-visit onboarding wizard steps, nav highlights,
// Finish/Skip persistence, and non-home route suppression.
describe("TutorialWizardProvider", () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens on / with fresh storage, progresses steps 1..3 with Back/Next/Finish, and persists completion", () => {
    function Inspector() {
      const ctx = useTutorialWizard();
      return (
        <div data-testid="state">
          {`${ctx.isTutorialOpen}|${ctx.tutorialStep}|${ctx.navHighlight ?? "none"}`}
        </div>
      );
    }

    render(
      <MemoryRouter initialEntries={["/"]}>
        <TutorialWizardProvider>
          <Inspector />
        </TutorialWizardProvider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("state").textContent).toBe("true|0|none");
    expect(screen.getByText("Welcome to OpenCost")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("state").textContent).toBe("true|1|dashboards");
    expect(screen.getByText("Dashboards")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("state").textContent).toBe("true|0|none");

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByTestId("state").textContent).toBe("true|2|reports");

    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByTestId("state").textContent).toBe("false|2|none");
    expect(storage.getItem(TUTORIAL_WIZARD_STORAGE_KEY)).toBe("1");
  });

  it("stays closed on non-home routes, skips via Skip tutorial, and guards hook usage", () => {
    const { result: nonHome } = renderHook(() => useTutorialWizard(), {
      wrapper: ({ children }) => (
        <MemoryRouter initialEntries={["/dashboards"]}>
          <TutorialWizardProvider>{children}</TutorialWizardProvider>
        </MemoryRouter>
      ),
    });
    expect(nonHome.current.isTutorialOpen).toBe(false);

    // Completed storage stays closed on /
    storage.setItem(TUTORIAL_WIZARD_STORAGE_KEY, "1");
    const { result: completed } = renderHook(() => useTutorialWizard(), {
      wrapper: ({ children }) => (
        <MemoryRouter initialEntries={["/"]}>
          <TutorialWizardProvider>{children}</TutorialWizardProvider>
        </MemoryRouter>
      ),
    });
    expect(completed.current.isTutorialOpen).toBe(false);

    // Optional hook returns null outside provider; required hook throws
    const { result: opt } = renderHook(() => useTutorialWizardOptional());
    expect(opt.current).toBeNull();
    expect(() => renderHook(() => useTutorialWizard())).toThrow(
      "useTutorialWizard must be used within TutorialWizardProvider",
    );
  });

  it("persists completion when Skip tutorial is clicked", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <TutorialWizardProvider>
          <div>Home</div>
        </TutorialWizardProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Skip tutorial" }));
    expect(storage.getItem(TUTORIAL_WIZARD_STORAGE_KEY)).toBe("1");
  });
});
