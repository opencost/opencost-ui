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
        "app/components/inference-*.tsx": {
          lines: 90,
          branches: 90,
          functions: 90,
          statements: 90,
        },
        "app/lib/{report-window-range,assets-api,legacy-util,share-encoding}.ts": {
          branches: 90,
        },
        "app/types/report.ts": {
          branches: 90,
        },
        "app/services/report-query.ts": {
          branches: 90,
        },
        "app/components/*.tsx": {
          lines: 80,
          perFile: true,
        },
      },
    },
  },
});
