# OpenCost UI Browser & Accessibility Tests

## Isolated Browser-Test Runtime

The primary frontend build and unit-test CI gates and `.nvmrc` remain on **Node 20**.

Because `@axe-core/playwright@4.14.1` declares `engines.node >= 22.12.0` while `@playwright/test@1.66.0` and `@axe-core/playwright@4.14.1` are kept at their pinned versions, isolated browser-test jobs (including the local SPA build inside browser-test CI jobs) run on **Node >= 22.12.0** (locally via a Node >= 22.12.0 toolchain or in CI via the pinned `mcr.microsoft.com/playwright:v1.66.0-noble` container / `node-version: "22"`).

Every `npm run test:e2e*` script runs `node e2e/scripts/check-browser-node.mjs` before launching Playwright to verify the runtime version and fail fast if invoked under Node 20.

## Commands

- Build production SPA: `npm run build`
- PR deterministic Chromium + timezone + accessibility suites: `npm run test:e2e:pr`
- Accessibility suite only: `npm run test:e2e:a11y`
- Pinned OpenCost stack reconciliation (requires `OPENCOST_API_URL`): `npm run test:e2e:stack`
- Read-only public demo smoke: `E2E_SKIP_SERVER=1 npm run test:e2e:demo`
