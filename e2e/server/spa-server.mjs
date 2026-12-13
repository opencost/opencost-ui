import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.E2E_PORT || 4173);
const HOST = process.env.E2E_HOST || "127.0.0.1";
const DIST_DIR = path.resolve(process.cwd(), "build/client");
const API_PROXY_TARGET = process.env.OPENCOST_API_URL || "";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
};

function safeResolve(urlPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname.split("?")[0]);
  } catch {
    return null;
  }
  const clean = path.posix.normalize(decoded).replace(/^\/+/, "");
  const resolved = path.resolve(DIST_DIR, clean);
  if (!resolved.startsWith(DIST_DIR)) {
    return null;
  }
  return resolved;
}

const server = http.createServer(async (req, res) => {
  const reqUrl = req.url || "/";
  const pathname = reqUrl.split("?")[0];

  if (API_PROXY_TARGET && pathname.startsWith("/model/")) {
    try {
      // Strip the /model deployment prefix before forwarding to the raw OpenCost API
      // (mirrors vite.config.ts rewrite and nginx proxy_pass).
      const upstreamPath = reqUrl.replace(/^\/model/, "") || "/";
      const targetUrl = new URL(upstreamPath, API_PROXY_TARGET);
      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers: { accept: "application/json" },
      });
      res.writeHead(upstream.status, {
        "content-type": upstream.headers.get("content-type") || "application/json",
      });
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.end(buf);
      return;
    } catch (err) {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(err) }));
      return;
    }
  }

  let filePath = safeResolve(pathname);
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, "index.html");
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end("Production build not found in build/client. Run npm run build first.");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "content-type": MIME_TYPES[ext] || "application/octet-stream",
    "cache-control": "no-store",
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`OpenCost UI SPA server listening at http://${HOST}:${PORT}`);
});
