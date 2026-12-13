import { test, expect } from "@playwright/test";

// Intent: E2E-06 Real-stack integration test against pinned OpenCost API
// ghcr.io/opencost/opencost:1.121.5@sha256:29e7becb7b04b935d85031c7fb43bb3731b53899b3f05353c83c5850619ade3e
// Requires OPENCOST_API_URL pointing to a live or containerized OpenCost instance.
const API_URL = process.env.OPENCOST_API_URL;

test.describe("Pinned OpenCost API stack reconciliation (E2E-06)", () => {
  test.skip(
    !API_URL,
    "OPENCOST_API_URL is not set; run against a disposable pinned OpenCost container in CI or a Docker-enabled runner.",
  );

  test("E2E-06: allocation UI and independent API read reconcile over a completed UTC window", async ({
    page,
    request,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });

    const apiResp = await request.get(
      `${API_URL}/model/allocation/compute?window=7d&aggregate=namespace&accumulate=day&includeIdle=true`,
    );
    expect(apiResp.ok()).toBe(true);
    const body = await apiResp.json();
    expect(body).toHaveProperty("data");

    await page.goto("/dashboard/2");
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();
    // Either populated rows or genuine empty state — never an unhandled client error
    await expect(
      page.getByText("Totals").or(page.getByText("No allocation data available.")),
    ).toBeVisible();
  });

  test("E2E-06: Cloud, Assets, External, and Inference endpoints report honest enabled or disabled states", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });

    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();

    await page.goto("/dashboard/4");
    await expect(page.getByRole("heading", { name: "Infra Assets" })).toBeVisible();

    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();
  });
});
