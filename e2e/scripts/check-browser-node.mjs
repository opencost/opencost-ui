const MIN_MAJOR = 22;
const MIN_MINOR = 12;
const MIN_PATCH = 0;

function parseSemver(version) {
  const [major = 0, minor = 0, patch = 0] = version
    .replace(/^v/, "")
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  return { major, minor, patch };
}

function meetsMinimum(current) {
  if (current.major !== MIN_MAJOR) return current.major > MIN_MAJOR;
  if (current.minor !== MIN_MINOR) return current.minor > MIN_MINOR;
  return current.patch >= MIN_PATCH;
}

const current = parseSemver(process.versions.node);
if (!meetsMinimum(current)) {
  console.error(
    [
      `Browser test runtime check failed: Node v${process.versions.node} does not satisfy`,
      `@axe-core/playwright@4.14.1's declared engine requirement (Node >=${MIN_MAJOR}.${MIN_MINOR}.${MIN_PATCH}).`,
      "Primary frontend/unit CI gates and .nvmrc remain on Node 20; run Playwright browser-test suites (and their local browser-job SPA builds) in an isolated",
      "Node >=22.12.0 runtime (or the pinned mcr.microsoft.com/playwright:v1.66.0-noble container).",
    ].join(" "),
  );
  process.exit(1);
}

console.log(
  `Verified isolated browser-test Node runtime: v${process.versions.node} (>= ${MIN_MAJOR}.${MIN_MINOR}.${MIN_PATCH})`,
);
