import {
  test,
  expect,
  setupClipboardCapture,
  readCapturedClipboard,
} from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";

// Intent: E2E-01..05 Cross-page user acceptance journeys.
test.describe("Cross-page acceptance journeys (E2E-01..05)", () => {
  test("E2E-01 & E2E-05: navigate Home -> Allocations -> Cloud -> Infra Assets -> Inference -> Reports", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByText("$41.00").first()).toBeVisible();

    await page.keyboard.press("/");
    const search = page.getByPlaceholder(/Search dashboards, reports, pages/i);
    await search.fill("Allocations");
    await page.getByText("Allocations").first().click();
    await expect(page).toHaveURL(/\/dashboard\/2$/);
    await expect(page.getByText("$41.00").first()).toBeVisible();

    await page.goto("/dashboard/3");
    await expect(page.getByText("$150.00").first()).toBeVisible();

    await page.goto("/dashboard/4");
    await expect(page.getByText("prod-node-alpha").first()).toBeVisible();

    await page.goto("/dashboard/5");
    await expect(page.getByText("llama-3-70b").first()).toBeVisible();

    await page.getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("E2E-02: create dashboard, add widgets, save, duplicate, share, import in clean context, and delete duplicate", async ({
    browser,
    baseURL,
    browserName,
    api,
  }) => {
    const senderCtx = await browser.newContext();
    const page = await senderCtx.newPage();
    await setupClipboardCapture(senderCtx, page, browserName);
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    await api.trackPage(page);

    await page.goto(`${baseURL}/dashboards`);
    await page.getByRole("button", { name: /Create Dashboard/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Dashboard Name").fill("Journey Board");
    await modal.getByRole("button", { name: "Create Dashboard" }).click();

    await page.getByRole("button", { name: "Add Widgets" }).click();
    await page.getByText("Add Widget").first().click();
    const addModal = page.locator(".cds--modal.is-visible");
    await addModal.getByLabel("Widget Type").selectOption("assets-visualization");
    await addModal.getByLabel("Column span").selectOption("4");
    await addModal.getByRole("button", { name: "Add" }).click();
    await page.getByRole("button", { name: "Save Layout" }).click();

    await page.getByRole("button", { name: "More options" }).first().click();
    await page.getByRole("menuitem", { name: "Duplicate Dashboard" }).click();
    await expect(page.getByRole("heading", { name: "Copy of Journey Board" })).toBeVisible();
    const dupUrl = page.url();

    await page.getByRole("button", { name: "Share" }).click();
    const shareUrl = await readCapturedClipboard(page, browserName);

    const rxCtx = await browser.newContext();
    const rxPage = await rxCtx.newPage();
    await rxPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    await api.trackPage(rxPage);

    await rxPage.goto(shareUrl);
    await rxPage.getByRole("button", { name: "Import Dashboard" }).click();
    await expect(rxPage.getByRole("heading", { name: "Copy of Journey Board" })).toBeVisible();
    await expect(rxPage.getByText("prod-node-alpha").first()).toBeVisible();

    // Delete duplicate in sender and verify missing resource
    await page.goto(`${baseURL}/dashboards`);
    const dupRow = page.locator("tr", { hasText: "Copy of Journey Board" });
    await dupRow.getByRole("button", { name: "Delete dashboard" }).click();
    await page.locator(".cds--modal.is-visible").getByRole("button", { name: "Delete" }).click();
    await page.goto(dupUrl);
    await expect(page.getByText("Dashboard not found")).toBeVisible();

    await senderCtx.close();
    await rxCtx.close();
  });

  test("E2E-03: private allocation report with custom UTC window, 2 measures, filter suggestion, save, favorite, reload, CSV, and Save As Copy", async ({
    page,
    api,
  }) => {
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Private Journey Report");
    await modal.locator("select").nth(1).selectOption("private");
    await modal.getByRole("button", { name: "Create Report" }).click();

    // Custom UTC date range
    await page.locator("#report-window-preset").selectOption("custom");
    await page.locator("#report-window-start").fill("2026-02-01");
    await page.locator("#report-window-end").fill("2026-02-07");

    // 2 measures (CPU + RAM)
    await page.locator("select").filter({ hasText: "Total Cost" }).first().selectOption("cpuCost");
    await page.getByRole("button", { name: /\+ Add Measure/i }).click();
    await page.locator("select").filter({ hasText: "Total Cost" }).nth(1).selectOption("ramCost");
    await expect(page.getByText("$24.00").first()).toBeVisible();

    // Filter suggestion from autocomplete
    await page.getByRole("button", { name: "+ Add Filter Group" }).click();
    const filterInput = page.locator("aside input[type='text'], aside input:not([type])").last();
    await filterInput.click();
    await page.getByRole("button", { name: "apps" }).first().click();
    await expect
      .poll(() =>
        api.requests.some(
          (r) => r.path === "/allocation/compute" && (r.params.filter || "").includes("apps"),
        ),
      )
      .toBe(true);

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: /Favorite/i }).click();
    await page.reload();
    await expect(page.getByText("CPU Cost, RAM Cost by Namespace")).toBeVisible();

    const [dl] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    const stream = await dl.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream!) chunks.push(Buffer.from(c));
    expect(parseCsv(Buffer.concat(chunks).toString("utf-8"))[0]).toEqual([
      "Namespace",
      "CPU Cost, RAM Cost",
    ]);

    await page.getByRole("button", { name: "Save As Copy" }).click();
    await expect(
      page.getByRole("heading", { name: "Private Journey Report (Copy)" }),
    ).toBeVisible();
  });

  test("E2E-04: Settings EUR currency + Cloud report share/import produces EUR UI on sender, USD UI on receiver, and identical numeric CSV", async ({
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

    await senderPage.goto(`${baseURL}/settings`);
    await senderPage.getByLabel("Default Currency").selectOption("EUR");
    await senderPage.getByRole("button", { name: "Save changes" }).click();

    await senderPage.goto(`${baseURL}/reports`);
    await senderPage.getByRole("button", { name: /Create Report/i }).click();
    const modal = senderPage.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("EUR Cloud Report");
    await modal.locator("select").first().selectOption("cloudCost");
    await modal.getByRole("button", { name: "Create Report" }).click();
    await expect(senderPage.getByText("€150.00").first()).toBeVisible();

    const [dl1] = await Promise.all([
      senderPage.waitForEvent("download"),
      senderPage.getByRole("button", { name: "Export" }).click(),
    ]);
    const s1 = await dl1.createReadStream();
    const b1: Buffer[] = [];
    for await (const c of s1!) b1.push(Buffer.from(c));
    const senderCsv = parseCsv(Buffer.concat(b1).toString("utf-8"));

    await senderPage.getByRole("button", { name: /Back to Reports/i }).click();
    await senderPage
      .locator("tr", { hasText: "EUR Cloud Report" })
      .getByRole("button", { name: "Share report" })
      .click();
    const shareUrl = await readCapturedClipboard(senderPage, browserName);

    const rxCtx = await browser.newContext();
    const rxPage = await rxCtx.newPage();
    await rxPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    await api.trackPage(rxPage);

    await rxPage.goto(shareUrl);
    await rxPage.getByRole("button", { name: "Import Report" }).click();
    await expect(rxPage.getByText("$150.00").first()).toBeVisible();

    const [dl2] = await Promise.all([
      rxPage.waitForEvent("download"),
      rxPage.getByRole("button", { name: "Export" }).click(),
    ]);
    const s2 = await dl2.createReadStream();
    const b2: Buffer[] = [];
    for await (const c of s2!) b2.push(Buffer.from(c));
    const rxCsv = parseCsv(Buffer.concat(b2).toString("utf-8"));

    expect(rxCsv).toEqual(senderCsv);
    await senderCtx.close();
    await rxCtx.close();
  });
});
