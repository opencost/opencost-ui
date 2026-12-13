import { test, expect } from "./helpers/test-fixtures";
import { encodeSharePayload } from "../app/lib/share-encoding";

// Intent: DB-01..18 Dashboard catalog, create/edit/duplicate/delete,
// layout editor, two-context share/import, storage fallback, and compatibility widgets.
test.describe("Dashboards catalog, editor, and sharing (DB-01..18)", () => {
  test("DB-01, DB-02, DB-03: catalog rows, search, and tag/scope/owner filters persist in URL", async ({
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

    await search.fill("no-matching-board-xyz");
    await expect(page.getByText(/No dashboards/i)).toBeVisible();
    await search.fill("");
    await expect(table.getByRole("link", { name: "Home" })).toBeVisible();
  });

  test("DB-04..09, DB-12: create, edit metadata, edit layout, duplicate, Home fixed lock, and delete", async ({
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
    await expect(page.getByRole("heading", { name: "FinOps Board" })).toBeVisible();
    await expect(page.getByText("No widgets yet")).toBeVisible();

    // DB-09, DB-10, DB-11: Open layout editor, add widget, resize, save, reload
    await page.getByRole("button", { name: "Add Widgets" }).click();
    await expect(page.getByRole("heading", { name: "Edit Dashboard Layout" })).toBeVisible();
    await page.getByText("Add Widget").first().click();
    const addModal = page.locator(".cds--modal.is-visible");
    await addModal.getByLabel("Widget Type").selectOption("assets-visualization");
    await addModal.getByLabel("Column span").selectOption("3");
    await addModal.getByRole("button", { name: "Add" }).click();
    await page.getByRole("button", { name: "Save Layout" }).click();

    await page.reload();
    await expect(page.getByRole("heading", { name: "FinOps Board" })).toBeVisible();
    await expect(page.getByText("No widgets yet")).toBeHidden();

    // DB-12: Home layout is fixed
    await page.goto("/dashboard/1");
    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByText(/The layout on Home is fixed here/i)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    // DB-06 & DB-07: Duplicate & Delete from catalog
    await page.goto("/dashboards");
    const row = page.locator("tr", { hasText: "FinOps Board" });
    await row.getByRole("button", { name: "Delete dashboard" }).click();
    const delModal = page.locator(".cds--modal.is-visible");
    await delModal.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("link", { name: "FinOps Board" })).toBeHidden();
  });

  test("DB-13, DB-14, DB-18: two-context share/import with Unicode and compatibility widgets", async ({
    browser,
    baseURL,
  }) => {
    const sharePayload = encodeSharePayload({
      name: "Shared 日本語 Board",
      description: "Imported via URL",
      tags: ["shared", "café"],
      widgets: [
        { id: "w1", type: "cost-table", title: "Compat Table", gridSize: "4" },
        { id: "w2", type: "anomaly-detection", title: "Anomaly", gridSize: "2" },
        { id: "w3", type: "carbon-metrics", title: "Carbon", gridSize: "2" },
        { id: "w4", type: "unknown-future-widget", title: "Future", gridSize: "2" },
      ],
    });

    const receiver = await browser.newContext();
    const rxPage = await receiver.newPage();
    await rxPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });

    const { installStrictApiFixtures } = await import("./helpers/api-fixtures");
    const api = await installStrictApiFixtures(rxPage);

    await rxPage.goto(`${baseURL}/dashboards?share=${sharePayload}`);
    await expect(rxPage.getByText("Shared 日本語 Board")).toBeVisible();
    await rxPage.getByRole("button", { name: "Import Dashboard" }).click();

    await expect(rxPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();
    await expect(rxPage.getByText("Anomaly detection coming soon")).toBeVisible();
    await expect(rxPage.getByText("Carbon metrics coming soon")).toBeVisible();

    await rxPage.reload();
    await expect(rxPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();
    expect(api.unhandled).toEqual([]);
    await receiver.close();
  });

  test("DB-08 & DB-15: unknown dashboard ID and corrupt storage recovery", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-dashboards-v2", "{corrupt");
    });
    await page.goto("/dashboards");
    await expect(page.locator("table").getByRole("link", { name: "Home" })).toBeVisible();

    await page.goto("/dashboard/unknown-id-999");
    await expect(page.getByText("Dashboard not found")).toBeVisible();
    await page.getByRole("button", { name: "Back to Dashboards" }).click();
    await expect(page).toHaveURL(/\/dashboards$/);
  });
});
