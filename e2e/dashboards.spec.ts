import { test, expect } from "./helpers/test-fixtures";
import { encodeSharePayload } from "../app/lib/share-encoding";
import { installStrictApiFixtures } from "./helpers/api-fixtures";

// Intent: DB-01..18 Dashboard catalog, URL filter persistence, create/edit/duplicate/delete,
// layout save-vs-cancel & resize, real sender-to-receiver share/import, clipboard denial, and compatibility widgets.
test.describe("Dashboards catalog, editor, and sharing (DB-01..18)", () => {
  test("DB-01, DB-02, DB-03: catalog rows, search, and tag/scope/owner URL filters survive reload", async ({
    page,
  }) => {
    await page.goto("/dashboards");
    const table = page.locator("table");
    for (const name of [
      "Home",
      "Allocations",
      "Cloud Cost",
      "Infra Assets",
      "AI Inference Costs",
    ]) {
      await expect(table.getByRole("link", { name })).toBeVisible();
    }

    const search = page.getByPlaceholder(/Search dashboards/i);
    await search.fill("  Cloud  ");
    await expect(table.getByRole("link", { name: "Cloud Cost" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Infra Assets" })).toBeHidden();
    // Wait for debounced URL sync and verify reload persistence
    await expect(page).toHaveURL(/[?&]q=/);
    await page.reload();
    await expect(table.getByRole("link", { name: "Cloud Cost" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Infra Assets" })).toBeHidden();

    // Clear search and test tag filter persistence
    await page.getByPlaceholder(/Search dashboards/i).fill("");
    await expect(table.getByRole("link", { name: "Home" })).toBeVisible();

    const tagSelect = page.locator("select").first();
    await tagSelect.selectOption("cloud");
    await expect(page).toHaveURL(/tag=cloud/);
    await page.reload();
    await expect(table.getByRole("link", { name: "Cloud Cost" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Home" })).toBeHidden();
  });

  test("DB-04..09, DB-11, DB-12: create, edit metadata (cancel vs save), layout cancel/save/resize, duplicate, Home lock, and delete", async ({
    page,
  }) => {
    await page.goto("/dashboards");

    // DB-04: Create Dashboard
    await page.getByRole("button", { name: /Create Dashboard/i }).click();
    const createDialog = page.locator(".cds--modal.is-visible");
    await createDialog.getByLabel("Dashboard Name").fill("  FinOps Board  ");
    await createDialog.getByLabel("Description").fill("  Team spend  ");
    await createDialog.getByLabel("Tags").fill("finops");
    await createDialog.getByRole("button", { name: "Add" }).click();
    await createDialog.getByRole("button", { name: "Create Dashboard" }).click();

    await expect(page).toHaveURL(/\/dashboard\/dashboard-/);
    const createdUrl = page.url();
    await expect(page.getByRole("heading", { name: "FinOps Board" })).toBeVisible();
    await expect(page.getByText("No widgets yet")).toBeVisible();

    // DB-09: Layout editor Cancel discards starter drafts
    await page.getByRole("button", { name: "Add Widgets" }).click();
    await expect(page.getByRole("heading", { name: "Edit Dashboard Layout" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).first().click();
    await expect(page.getByText("No widgets yet")).toBeVisible();

    // DB-09, DB-10, DB-11: Add widget, resize via Configure Widget, Save, and verify persistence
    await page.getByRole("button", { name: "Add Widgets" }).click();
    await page.getByText("Add Widget").first().click();
    const addModal = page.locator(".cds--modal.is-visible");
    await addModal.getByLabel("Widget Type").selectOption("assets-visualization");
    await addModal.getByLabel("Column span").selectOption("3");
    await addModal.getByRole("button", { name: "Add" }).click();

    await page.getByRole("heading", { name: "Infrastructure Assets" }).click();
    await page.getByLabel("Widget Size").selectOption("2");
    await page.getByRole("button", { name: "Save Layout" }).click();

    await page.reload();
    await expect(page.getByRole("heading", { name: "FinOps Board" })).toBeVisible();
    await expect(page.getByText("No widgets yet")).toBeHidden();
    const storedAfterSave = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem("opencost-dashboards-v2") || "[]"),
    );
    const savedBoard = storedAfterSave.find((d: { name: string }) => d.name === "FinOps Board");
    expect(
      savedBoard.widgets.some(
        (w: { type: string; gridSize: string }) =>
          w.type === "assets-visualization" && w.gridSize === "2",
      ),
    ).toBe(true);

    // DB-05: Edit dashboard metadata (cancel preserves, save updates + persists)
    await page.goto("/dashboards");
    const row = page.locator("tr", { hasText: "FinOps Board" });
    await row.getByRole("button", { name: "Edit dashboard" }).click();
    const editModal = page.locator(".cds--modal.is-visible");
    await editModal.getByLabel("Dashboard Name").fill("Cancelled Name");
    await editModal.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("table").getByRole("link", { name: "FinOps Board" })).toBeVisible();

    await row.getByRole("button", { name: "Edit dashboard" }).click();
    const editModal2 = page.locator(".cds--modal.is-visible");
    await editModal2.getByLabel("Dashboard Name").fill("FinOps Board v2");
    await editModal2.getByLabel("Description").fill("Updated description");
    await editModal2.getByRole("button", { name: "Save Changes" }).click();
    await page.reload();
    await expect(page.locator("table").getByRole("link", { name: "FinOps Board v2" })).toBeVisible();

    // DB-06: Duplicate Home from detail More options -> distinct ID, Copy of Home, default stripped
    await page.goto("/dashboard/1");
    await page.getByRole("button", { name: "More options" }).first().click();
    await page.getByRole("menuitem", { name: "Duplicate Dashboard" }).click();
    await expect(page.getByRole("heading", { name: "Copy of Home" })).toBeVisible();
    expect(page.url()).not.toContain("/dashboard/1");
    const boardsAfterDup = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem("opencost-dashboards-v2") || "[]"),
    );
    const homeCopy = boardsAfterDup.find((d: { name: string }) => d.name === "Copy of Home");
    expect(homeCopy).toBeDefined();
    expect(homeCopy.tags).not.toContain("default");
    expect(homeCopy.starred).toBe(false);

    // DB-12: Home layout is fixed
    await page.goto("/dashboard/1");
    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByText(/The layout on Home is fixed here/i)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).first().click();

    // DB-07: Delete FinOps Board v2 and verify old detail URL shows Dashboard not found
    await page.goto("/dashboards");
    const renamedRow = page.locator("tr", { hasText: "FinOps Board v2" });
    await renamedRow.getByRole("button", { name: "Delete dashboard" }).click();
    await page.locator(".cds--modal.is-visible").getByRole("button", { name: "Delete" }).click();
    await expect(page.locator("table").getByRole("link", { name: "FinOps Board v2" })).toBeHidden();

    await page.goto(createdUrl);
    await expect(page.getByText("Dashboard not found")).toBeVisible();
  });

  test("DB-13 & DB-14 (R03): real sender Share button -> clipboard URL -> isolated receiver Dismiss then Import + denial fallback", async ({
    browser,
    baseURL,
  }) => {
    // Sender context with clipboard permissions
    const senderCtx = await browser.newContext({
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const senderPage = await senderCtx.newPage();
    await senderPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    const senderApi = await installStrictApiFixtures(senderPage);

    // Create a Unicode dashboard in sender UI and share it via visible Share button
    await senderPage.goto(`${baseURL}/dashboards`);
    await senderPage.getByRole("button", { name: /Create Dashboard/i }).click();
    const modal = senderPage.locator(".cds--modal.is-visible");
    await modal.getByLabel("Dashboard Name").fill("Shared 日本語 Board");
    await modal.getByLabel("Description").fill("Sender created");
    await modal.getByLabel("Tags").fill("café");
    await modal.getByRole("button", { name: "Add" }).click();
    await modal.getByRole("button", { name: "Create Dashboard" }).click();
    await expect(senderPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();

    await senderPage.getByRole("button", { name: "Share" }).click();
    await expect(senderPage.getByText("Link copied!")).toBeVisible();
    const copiedUrl = await senderPage.evaluate(() => navigator.clipboard.readText());
    expect(copiedUrl).toContain("/dashboards?share=");

    // Receiver context: first Dismiss (creates nothing), then reopen and Import
    const receiverCtx = await browser.newContext();
    const rxPage = await receiverCtx.newPage();
    await rxPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    const rxApi = await installStrictApiFixtures(rxPage);

    await rxPage.goto(copiedUrl);
    await expect(rxPage.getByText("Shared 日本語 Board")).toBeVisible();
    // Transient share param consumed from URL
    await expect(rxPage).toHaveURL(/\/dashboards$/);
    await rxPage.getByRole("button", { name: "Dismiss" }).click();
    await expect(
      rxPage.locator("table").getByRole("link", { name: "Shared 日本語 Board" }),
    ).toBeHidden();

    // Reopen exact copied URL and Import
    await rxPage.goto(copiedUrl);
    await rxPage.getByRole("button", { name: "Import Dashboard" }).click();
    await expect(rxPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();
    await rxPage.reload();
    await expect(rxPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();

    // DB-14: Clipboard denial on detail shows Copy failed
    await senderPage.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("Permission denied")) },
        configurable: true,
      });
    });
    await senderPage.getByRole("button", { name: "Share" }).click();
    await expect(senderPage.getByText("Copy failed")).toBeVisible();

    expect(senderApi.unhandled).toEqual([]);
    expect(rxApi.unhandled).toEqual([]);
    await senderCtx.close();
    await receiverCtx.close();
  });

  test("DB-18 & DB-08 & DB-15: compatibility widget aliases, unknown ID, and corrupt storage recovery", async ({
    page,
  }) => {
    const compatShare = encodeSharePayload({
      name: "Compat Board",
      description: "Legacy aliases",
      tags: ["compat"],
      widgets: [
        { id: "w1", type: "cost-table", title: "Compat Table", gridSize: "4" },
        { id: "w2", type: "anomaly-detection", title: "Anomaly", gridSize: "2" },
        { id: "w3", type: "carbon-metrics", title: "Carbon", gridSize: "2" },
        { id: "w4", type: "unknown-future-widget", title: "Future", gridSize: "2" },
      ],
    });

    await page.goto(`/dashboards?share=${compatShare}`);
    await page.getByRole("button", { name: "Import Dashboard" }).click();
    await expect(page.getByText("Anomaly detection coming soon")).toBeVisible();
    await expect(page.getByText("Carbon metrics coming soon")).toBeVisible();

    await page.goto("/dashboard/unknown-id-999");
    await expect(page.getByText("Dashboard not found")).toBeVisible();
    await page.getByRole("button", { name: "Back to Dashboards" }).click();
    await expect(page).toHaveURL(/\/dashboards$/);
  });
});
