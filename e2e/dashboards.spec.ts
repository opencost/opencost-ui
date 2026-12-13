import {
  test,
  expect,
  setupClipboardCapture,
  readCapturedClipboard,
} from "./helpers/test-fixtures";
import { encodeSharePayload } from "../app/lib/share-encoding";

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

    // Clear search and wait for debounced q= removal BEFORE seeding Alice & testing filters
    await page.getByPlaceholder(/Search dashboards/i).fill("");
    await expect(table.getByRole("link", { name: "Home" })).toBeVisible();
    await expect(page).not.toHaveURL(/q=/);

    // R02: Seed 4 single-difference conflicting dashboards so removing ANY single filter predicate fails
    await page.evaluate(() => {
      const existing = JSON.parse(window.localStorage.getItem("opencost-dashboards-v2") || "[]");
      const extras = [
        { id: "alice-cloud-starred", name: "Alice Starred Cloud", tags: ["cloud"], starred: true, owner: "Alice" },
        { id: "bob-cloud-starred", name: "Bob Starred Cloud", tags: ["cloud"], starred: true, owner: "Bob" },
        { id: "alice-cloud-public", name: "Alice Public Cloud", tags: ["cloud"], starred: false, owner: "Alice" },
        { id: "alice-alloc-starred", name: "Alice Starred Alloc", tags: ["allocation"], starred: true, owner: "Alice" },
      ];
      for (const ex of extras) {
        if (!existing.some((d: { id: string }) => d.id === ex.id)) {
          existing.push({
            ...ex,
            description: "Filter intersection fixture",
            widgets: [],
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
          });
        }
      }
      window.localStorage.setItem("opencost-dashboards-v2", JSON.stringify(existing));
    });
    await page.reload();

    // Assert intermediate AND combined memberships at every step
    const selects = page.locator("select");
    await selects.nth(0).selectOption("cloud");
    await expect(table.getByRole("link", { name: "Alice Starred Cloud" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Bob Starred Cloud" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Alice Public Cloud" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Alice Starred Alloc" })).toBeHidden();

    await selects.nth(1).selectOption("opencost");
    await expect(table.getByRole("link", { name: "Alice Starred Cloud" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Bob Starred Cloud" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Alice Public Cloud" })).toBeHidden();

    await selects.nth(2).selectOption("Alice");
    await expect(page).toHaveURL(/tag=cloud/);
    await expect(page).toHaveURL(/scope=opencost/);
    await expect(page).toHaveURL(/owner=Alice/);
    await page.reload();
    await expect(table.getByRole("link", { name: "Alice Starred Cloud" })).toBeVisible();
    await expect(table.getByRole("link", { name: "Bob Starred Cloud" })).toBeHidden();
    await expect(table.getByRole("link", { name: "Alice Public Cloud" })).toBeHidden();
    await expect(table.getByRole("link", { name: "Alice Starred Alloc" })).toBeHidden();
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
    // DB-10 & DB-11 (R02): Add all 9 selectable widget types across all 4 spans (1..4),
    // verify persisted types/spans/instance isolation across reload and responsive layout at 1280x800 and 768x1024
    await page.goto("/dashboards");
    await page.getByRole("button", { name: /Create Dashboard/i }).click();
    const matModal = page.locator(".cds--modal.is-visible");
    await matModal.getByLabel("Dashboard Name").fill("Matrix Span Board");
    await matModal.getByRole("button", { name: "Create Dashboard" }).click();
    await expect(page.getByRole("heading", { name: "Matrix Span Board" })).toBeVisible();

    await page.getByRole("button", { name: "Add Widgets" }).click();
    const allWidgetSpecs: Array<[string, "1" | "2" | "3" | "4"]> = [
      ["summary-cards", "1"],
      ["cloud-costs-chart", "2"],
      ["cloud-costs-table", "3"],
      ["cost-allocation-chart", "4"],
      ["cost-allocation-table", "1"],
      ["assets-visualization", "2"],
      ["inference-cost-chart", "3"],
      ["inference-cost-per-million", "4"],
      ["inference-idle-ranking", "2"],
    ];
    for (const [widgetType, span] of allWidgetSpecs) {
      await page.getByText("Add Widget").first().click();
      const addModal = page.locator(".cds--modal.is-visible");
      await addModal.getByLabel("Widget Type").selectOption(widgetType);
      await addModal.getByLabel("Column span").selectOption(span);
      await addModal.getByRole("button", { name: "Add" }).click();
      await expect(addModal).toBeHidden();
    }
    await page.getByRole("button", { name: "Save Layout" }).click();
    await page.reload();
    const persistedMatrix = await page.evaluate(() => {
      const boards = JSON.parse(window.localStorage.getItem("opencost-dashboards-v2") || "[]");
      const b = boards.find((x: { name: string }) => x.name === "Matrix Span Board");
      return (b?.widgets ?? []).map((w: { id: string; type: string; gridSize: string }) => ({
        id: w.id,
        type: w.type,
        gridSize: w.gridSize,
      }));
    });
    // New dashboards start with 2 starter widgets (summary-cards span 4, cloud-costs-chart span 2)
    // followed by all 9 explicitly added widget types across all 4 spans.
    expect(
      persistedMatrix.slice(2).map((w: { type: string; gridSize: string }) => [w.type, w.gridSize]),
    ).toEqual(allWidgetSpecs);
    expect(new Set(persistedMatrix.map((w: { id: string }) => w.id)).size).toBe(
      persistedMatrix.length,
    );

    // R02: Verify each of the 9 added widget types renders its own source-specific data
    // (rather than generic chart/table presence or title-only shells)
    const gridItems = page.locator(".dashboard-grid > div");
    await expect(gridItems).toHaveCount(persistedMatrix.length);
    const expectedWidgetRenderers: Array<[number, string, RegExp]> = [
      [2, ".metric-card", /\$41\.00/], // summary-cards (Home allocation fixture total)
      [3, ".cds--cc--chart-wrapper", /AWS/], // cloud-costs-chart
      [4, "table", /\$100\.00/], // cloud-costs-table (AWS $100.00 row)
      [5, ".cds--cc--chart-wrapper", /apps/], // cost-allocation-chart
      [6, "table", /apps/], // cost-allocation-table (apps namespace row)
      [7, ".cds--cc--chart-wrapper", /prod-node-alpha/], // assets-visualization (actual asset name, not generic currency tick)
      [8, ".cds--cc--chart-wrapper", /llama|gpt|claude|No inference/i], // inference-cost-chart
      [9, "[data-testid='inference-cost-per-million']", /llama|gpt|claude|\$/i], // inference-cost-per-million
      [10, "[data-testid='inference-idle-ranking']", /llama|gpt|claude|%/i], // inference-idle-ranking
    ];
    for (const [idx, visualSel, pattern] of expectedWidgetRenderers) {
      const container = gridItems.nth(idx);
      await expect(container).toBeVisible();
      await expect(container.locator(visualSel).first()).toBeVisible();
      await expect(container).toContainText(pattern);
    }

    // R02: Verify actual CSS grid track counts (4 / 2 / 1) and span widths across breakpoints
    const getGridTracks = () =>
      page.evaluate(() => {
        const grid = document.querySelector(".dashboard-grid");
        return grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length : 0;
      });
    const measureSpanWidths = async () => {
      const w1 = (await page.locator(".dashboard-grid-item-1").first().boundingBox())?.width ?? 0;
      const w2 = (await page.locator(".dashboard-grid-item-2").first().boundingBox())?.width ?? 0;
      const w3 = (await page.locator(".dashboard-grid-item-3").first().boundingBox())?.width ?? 0;
      const w4 = (await page.locator(".dashboard-grid-item-4").first().boundingBox())?.width ?? 0;
      return { w1, w2, w3, w4 };
    };
    await page.setViewportSize({ width: 1280, height: 800 });
    expect(await getGridTracks()).toBe(4);
    const desktop = await measureSpanWidths();
    expect(desktop.w4).toBeGreaterThan(desktop.w3);
    expect(desktop.w3).toBeGreaterThan(desktop.w2);
    expect(desktop.w2).toBeGreaterThan(desktop.w1);

    await page.setViewportSize({ width: 768, height: 1024 });
    expect(await getGridTracks()).toBe(2);
    const tablet = await measureSpanWidths();
    expect(tablet.w4).toBeGreaterThan(tablet.w1);

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await getGridTracks()).toBe(1);
    await page.setViewportSize({ width: 1280, height: 800 });

    // R02: Exercise all 4 Configure Widget sizes (1..4), save Duplicate to inspect its distinct ID &
    // copied config, then Remove the duplicate and verify original & siblings survive unchanged
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    for (const sz of ["1", "2", "4", "3"] as const) {
      await page.locator(".cds--tile").first().click();
      await page.getByLabel("Widget Size").selectOption(sz);
      // Verify the tile's grid-span wrapper class immediately reflects each intermediate size
      await expect(page.locator(".dashboard-grid > div").first()).toHaveClass(
        new RegExp(`dashboard-grid-item-${sz}`),
      );
    }
    const countBeforeDup = await page.getByRole("button", { name: "Duplicate" }).count();
    await page.getByRole("button", { name: "Duplicate" }).first().click();
    await expect(page.getByRole("button", { name: "Duplicate" })).toHaveCount(countBeforeDup + 1);
    await page.getByRole("button", { name: "Save Layout" }).click();

    const withDuplicate = await page.evaluate(() => {
      const boards = JSON.parse(window.localStorage.getItem("opencost-dashboards-v2") || "[]");
      const b = boards.find((x: { name: string }) => x.name === "Matrix Span Board");
      return (b?.widgets ?? []).map((w: { id: string; type: string; gridSize: string }) => ({
        id: w.id,
        type: w.type,
        gridSize: w.gridSize,
      }));
    });
    expect(withDuplicate).toHaveLength(persistedMatrix.length + 1);
    const duplicatedWidget = withDuplicate[withDuplicate.length - 1];
    expect(duplicatedWidget.id).not.toBe(withDuplicate[0].id);
    expect(duplicatedWidget.type).toBe(withDuplicate[0].type);
    expect(duplicatedWidget.gridSize).toBe("3");

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("button", { name: "Remove" }).last().click();
    await expect(page.getByRole("button", { name: "Duplicate" })).toHaveCount(countBeforeDup);
    await page.getByRole("button", { name: "Save Layout" }).click();
    await page.reload();
    const afterEditSpans = await page.evaluate(() => {
      const boards = JSON.parse(window.localStorage.getItem("opencost-dashboards-v2") || "[]");
      const b = boards.find((x: { name: string }) => x.name === "Matrix Span Board");
      return (b?.widgets ?? []).map((w: { id: string; gridSize: string }) => ({
        id: w.id,
        gridSize: w.gridSize,
      }));
    });
    expect(afterEditSpans).toHaveLength(persistedMatrix.length);
    expect(afterEditSpans[0].id).toBe(withDuplicate[0].id);
    expect(afterEditSpans[0].gridSize).toBe("3");
    expect(afterEditSpans.slice(2).map((w: { gridSize: string }) => w.gridSize)).toEqual(
      allWidgetSpecs.map(([, span]) => span),
    );
  });

  test("DB-13 & DB-14 (R03): real sender Share button -> clipboard URL -> isolated receiver Dismiss then Import + list/detail denial fallback", async ({
    browser,
    baseURL,
    browserName,
    api,
  }) => {
    const senderCtx = await browser.newContext();
    const senderPage = await senderCtx.newPage();
    await setupClipboardCapture(senderCtx, senderPage, browserName);
    await senderPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    await api.trackPage(senderPage);

    // Create a Unicode dashboard WITH widgets, custom spans, description, and tags in sender UI
    await senderPage.goto(`${baseURL}/dashboards`);
    await senderPage.getByRole("button", { name: /Create Dashboard/i }).click();
    const modal = senderPage.locator(".cds--modal.is-visible");
    await modal.getByLabel("Dashboard Name").fill("Shared 日本語 Board");
    await modal.getByLabel("Description").fill("Sender preserved description");
    await modal.getByLabel("Tags").fill("café");
    await modal.getByRole("button", { name: "Add" }).click();
    await modal.getByRole("button", { name: "Create Dashboard" }).click();
    await expect(senderPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();

    // Add 2 widgets with distinct spans so order + spans + widget types are preserved across import
    await senderPage.getByRole("button", { name: "Add Widgets" }).click();
    await senderPage.getByText("Add Widget").first().click();
    let addModal = senderPage.locator(".cds--modal.is-visible");
    await addModal.getByLabel("Widget Type").selectOption("summary-cards");
    await addModal.getByLabel("Column span").selectOption("4");
    await addModal.getByRole("button", { name: "Add" }).click();

    await senderPage.getByText("Add Widget").first().click();
    addModal = senderPage.locator(".cds--modal.is-visible");
    await addModal.getByLabel("Widget Type").selectOption("assets-visualization");
    await addModal.getByLabel("Column span").selectOption("2");
    await addModal.getByRole("button", { name: "Add" }).click();
    await senderPage.getByRole("button", { name: "Save Layout" }).click();

    await senderPage.getByRole("button", { name: "Share" }).click();
    await expect(senderPage.getByText("Link copied!")).toBeVisible();
    const copiedUrl = await readCapturedClipboard(senderPage, browserName);
    expect(copiedUrl).toContain("/dashboards?share=");

    // Receiver context: first Dismiss (creates nothing), then reopen and Import
    const receiverCtx = await browser.newContext();
    const rxPage = await receiverCtx.newPage();
    await rxPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    await api.trackPage(rxPage);

    await rxPage.goto(copiedUrl);
    await expect(rxPage.getByText("Shared 日本語 Board")).toBeVisible();
    await expect(rxPage).toHaveURL(/\/dashboards$/);
    await rxPage.getByRole("button", { name: "Dismiss" }).click();
    await expect(
      rxPage.locator("table").getByRole("link", { name: "Shared 日本語 Board" }),
    ).toBeHidden();

    // Reopen exact copied URL and Import -> verify description, tags, widget order & spans survive reload
    await rxPage.goto(copiedUrl);
    await rxPage.getByRole("button", { name: "Import Dashboard" }).click();
    await expect(rxPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();
    await expect(rxPage.getByText("Sender preserved description")).toBeVisible();
    await rxPage.reload();
    await expect(rxPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();

    const importedBoard = await rxPage.evaluate(() => {
      const all = JSON.parse(window.localStorage.getItem("opencost-dashboards-v2") || "[]");
      return all.find((d: { name: string }) => d.name === "Shared 日本語 Board");
    });
    expect(importedBoard).toMatchObject({
      name: "Shared 日本語 Board",
      description: "Sender preserved description",
      tags: ["café"],
    });
    // R03: Verify COMPLETE imported widget layout (starter + added widgets, exact order & spans)
    expect(
      importedBoard.widgets.map((w: { type: string; gridSize: string }) => [w.type, w.gridSize]),
    ).toEqual([
      ["summary-cards", "4"],
      ["cloud-costs-chart", "2"],
      ["summary-cards", "4"],
      ["assets-visualization", "2"],
    ]);

    // R03: Sentinel-reset clipboard before clicking catalog list-view Share so a no-op handler fails
    await senderPage.goto(`${baseURL}/dashboards`);
    await senderPage.evaluate(async () => {
      try {
        await navigator.clipboard.writeText("__SENTINEL__");
      } catch {
        // Fallback shim captures below
      }
      (window as unknown as { __capturedClipboard?: string }).__capturedClipboard = "__SENTINEL__";
    });
    const listShareRow = senderPage.locator("tr", { hasText: "Shared 日本語 Board" });
    await listShareRow.getByRole("button", { name: "Share dashboard" }).click();
    await expect
      .poll(() => readCapturedClipboard(senderPage, browserName))
      .not.toBe("__SENTINEL__");
    const listCopiedUrl = await readCapturedClipboard(senderPage, browserName);
    expect(listCopiedUrl).toContain("/dashboards?share=");

    // R03: Actually import the catalog-shared URL in a fresh receiver and verify complete payload preservation
    const rxCatalogCtx = await browser.newContext();
    const rxCatalogPage = await rxCatalogCtx.newPage();
    await rxCatalogPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    await api.trackPage(rxCatalogPage);
    await rxCatalogPage.goto(listCopiedUrl);
    await expect(rxCatalogPage.getByText("Shared 日本語 Board")).toBeVisible();
    await rxCatalogPage.getByRole("button", { name: "Import Dashboard" }).click();
    await expect(rxCatalogPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();
    await rxCatalogPage.reload();
    const catalogImportedBoard = await rxCatalogPage.evaluate(() => {
      const all = JSON.parse(window.localStorage.getItem("opencost-dashboards-v2") || "[]");
      return all.find((d: { name: string }) => d.name === "Shared 日本語 Board");
    });
    expect(catalogImportedBoard).toMatchObject({
      name: "Shared 日本語 Board",
      description: "Sender preserved description",
      tags: ["café"],
    });
    expect(
      catalogImportedBoard.widgets.map((w: { type: string; gridSize: string }) => [w.type, w.gridSize]),
    ).toEqual([
      ["summary-cards", "4"],
      ["cloud-costs-chart", "2"],
      ["summary-cards", "4"],
      ["assets-visualization", "2"],
    ]);
    await rxCatalogCtx.close();

    // DB-14: Clipboard denial on BOTH detail view and catalog list view
    await senderPage.locator("table").getByRole("link", { name: "Shared 日本語 Board" }).click();
    await expect(senderPage.getByRole("heading", { name: "Shared 日本語 Board" })).toBeVisible();
    await senderPage.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("Permission denied")) },
        configurable: true,
      });
    });
    await senderPage.getByRole("button", { name: "Share", exact: true }).click();
    await expect(senderPage.getByText("Copy failed")).toBeVisible();

    await senderPage.goto(`${baseURL}/dashboards`);
    await senderPage.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("Permission denied")) },
        configurable: true,
      });
    });
    const listRow = senderPage.locator("tr", { hasText: "Shared 日本語 Board" });
    await listRow.getByRole("button", { name: "Share dashboard" }).click();
    await expect(senderPage.getByText(/copy|failed/i).first()).toBeVisible();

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

    // DB-15: Corrupt localStorage recovers cleanly to the 5 default dashboards
    await page.evaluate(() => {
      window.localStorage.setItem("opencost-dashboards-v2", "{corrupt-json");
    });
    await page.reload();
    for (const name of ["Home", "Allocations", "Cloud Cost", "Infra Assets", "AI Inference Costs"]) {
      await expect(page.locator("table").getByRole("link", { name })).toBeVisible();
    }
  });
});
