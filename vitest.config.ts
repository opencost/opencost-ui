import path from "node:path";
import { defineConfig } from "vitest/config";

// Separate from vite.config.ts on purpose: the React Router plugin there
// expects a full app build and must not run under the test runner.
export default defineConfig({
  resolve: {
    alias: {
      "~": path.resolve(__dirname, "app"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./app/test/setup.ts"],
    include: ["app/**/*.test.{ts,tsx}"],
    css: false,
    coverage: {
      provider: "v8",
      include: ["app/**/*.{ts,tsx,js,jsx}"],
      exclude: [
        "app/**/*.test.*",
        "app/test/**",
        "app/**/*.d.ts",
        "app/routes.ts",
        "app/components/legacy/**",
        "app/routes/legacy/**",
        "app/util/legacy-router-shim.ts",
      ],
      reporter: ["text", "html", "json-summary", "lcov"],
      thresholds: {
        lines: 80,
        branches: 80,
        functions: 80,
        statements: 80,
        "app/lib/inference-cost.ts": {
          lines: 90,
          branches: 90,
          functions: 90,
          statements: 90,
        },
        "app/services/inference-cost.ts": {
          lines: 90,
          branches: 90,
          functions: 90,
          statements: 90,
        },
        "app/components/inference-cost-widget.tsx": {
          lines: 90,
          branches: 90,
          functions: 90,
          statements: 90,
        },
        "app/components/inference-cost-per-million-widget.tsx": {
          lines: 90,
          branches: 90,
          functions: 90,
          statements: 90,
        },
        "app/components/inference-idle-widget.tsx": {
          lines: 90,
          branches: 90,
          functions: 90,
          statements: 90,
        },
        "app/components/inference-cost-shared.tsx": {
          lines: 90,
          branches: 90,
          functions: 90,
          statements: 90,
        },
        "app/lib/report-window-range.ts": { branches: 90 },
        "app/lib/assets-api.ts": { branches: 90 },
        "app/lib/legacy-util.ts": { branches: 90 },
        "app/lib/share-encoding.ts": { branches: 90 },
        "app/types/report.ts": { branches: 90 },
        "app/services/allocation.ts": { branches: 90 },
        "app/services/report-query.ts": { branches: 90 },
        "app/services/assets.ts": { branches: 90 },
        "app/services/cloud-cost.ts": { branches: 90 },
        "app/services/cloud-cost-day-totals.ts": { branches: 90 },
        "app/services/external-costs.ts": { branches: 90 },
        "app/services/report-filter-autocomplete.ts": { branches: 90 },
        "app/components/dashboard-context.tsx": { branches: 90 },
        "app/components/tutorial-wizard-context.tsx": { branches: 90 },
        "app/components/report-context.tsx": { branches: 90 },
        "app/components/settings-context.tsx": { branches: 90 },
        "app/components/theme-context.tsx": { branches: 90 },
        "app/components/*.tsx": {
          lines: 80,
          perFile: true,
        },
      },
    },
  },
});
