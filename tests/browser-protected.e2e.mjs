import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { realpath, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const { BROWSER_E2E_ROOT, PLAYWRIGHT_MODULE, CHROMIUM_EXECUTABLE } = process.env;
if (!BROWSER_E2E_ROOT || !PLAYWRIGHT_MODULE || !CHROMIUM_EXECUTABLE) {
  throw Error("BROWSER_E2E_ROOT, PLAYWRIGHT_MODULE and CHROMIUM_EXECUTABLE are required");
}
const safeRoot = await realpath(BROWSER_E2E_ROOT);
if (!safeRoot.startsWith("/tmp/")) throw Error("browser test root must be an isolated /tmp directory");
const origin = new URL(process.env.BROWSER_E2E_ORIGIN ?? "http://127.0.0.1:43888");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1" || !origin.port || origin.pathname !== "/") {
  throw Error("browser test origin must be HTTP loopback with an explicit port");
}
const base = origin.origin;
const { chromium } = await import(pathToFileURL(PLAYWRIGHT_MODULE).href);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=", "base64");
const docs = [
  {
    documentId: "test-doc", slug: "protected-test", updatedAt: "2026-10-01T00:00:00Z",
    body: "Test protected content\n\n![image](/uploads/protected.png)",
    metadata: { title: "Protected test", published: "2026-10-01", tags: [], password: "local-test-only-327", encrypted: true, hideHomeContent: true },
  },
  {
    documentId: "cover-doc", slug: "cover-only", updatedAt: "2026-10-02T00:00:00Z",
    body: "This post has no inline images.",
    metadata: { title: "Cover only", published: "2026-10-02", image: "/uploads/cover.png", tags: [], password: "local-cover-only" },
  },
];
const evidence = {
  isolated: true, initial_without_cookie: false, local_aes_unlock: false, cookie_httponly: false,
  image_loaded: false, protected_cover_deferred: false, protected_cover_loaded: false,
  changed_password_denied: false, withdrawn_denied: false,
};
const cms = createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://127.0.0.1");
  if (["/uploads/protected.png", "/uploads/cover.png"].includes(pathname)) {
    res.writeHead(200, { "content-type": "image/png" });
    return res.end(png);
  }
  if (["/api/published-content/posts", "/api/published-content/moments", "/api/published-content/series-items"].includes(pathname)) {
    const data = pathname.endsWith("/posts") ? docs : [];
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ data, meta: { pagination: { page: 1, pageCount: data.length ? 1 : 0 } } }));
  }
  res.writeHead(404).end();
});

async function unlock(page, doc, selector) {
  await page.locator('input[name="password"]').fill(doc.metadata.password);
  await page.locator('.password-gate form button[type="submit"]').click();
  await page.locator(".markdown-content").waitFor({ state: "visible", timeout: 15000 });
  await page.locator(selector).waitFor({ state: "visible", timeout: 10000 });
  await page.waitForFunction((selector) => {
    const img = document.querySelector(selector);
    return img?.complete && img.naturalWidth > 0 && !img.hasAttribute("data-image-failed");
  }, selector, { timeout: 10000 });
}

let server, browser;
try {
  cms.listen(0, "127.0.0.1");
  await once(cms, "listening");
  server = spawn(process.execPath, ["dist/server/entry.mjs"], {
    cwd: safeRoot, stdio: "ignore",
    env: {
      ...process.env, HOST: "127.0.0.1", PORT: origin.port, LIVE_PROBE_FILE: "",
      STRAPI_URL: "http://127.0.0.1:" + cms.address().port, STRAPI_API_TOKEN: "local-token",
      PROTECTED_MEDIA_SESSION_SECRET: "local-only-32-byte-session-test-secret",
    },
  });
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("isolated server exited before readiness");
    try { await fetch(base + "/"); break; } catch { await delay(100); }
  }
  browser = await chromium.launch({ headless: true, executablePath: CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
  const ctx = await browser.newContext();
  await ctx.route("**/*", (route) => {
    const request = route.request();
    return new URL(request.url()).origin === base && request.resourceType() !== "media" ? route.continue() : route.abort();
  });
  const page = await ctx.newPage();
  const resp = await page.goto(base + "/posts/protected-test/");
  assert.equal(resp.status(), 200, "protected post not rendered");
  const canonical = await page.locator('meta[property="og:url"]').getAttribute("content");
  assert.equal(new URL(canonical).origin, base, "isolated build site origin must match loopback test origin");
  const image = base + "/uploads/protected.png";
  evidence.initial_without_cookie = (await page.request.get(image)).status() === 404;
  await unlock(page, docs[0], ".markdown-content img");
  evidence.local_aes_unlock = (await page.locator(".markdown-content").textContent()).includes("Test protected content");
  evidence.cookie_httponly = (await ctx.cookies()).some(c => c.name.startsWith("protected_media_") && c.httpOnly);
  evidence.image_loaded = true;

  // The first post's media cookie cannot open another post's cover. Unlocking
  // the second post must request a new session even without any body images.
  const cover = base + "/uploads/cover.png";
  assert.equal((await page.request.get(cover)).status(), 404);
  const requests = [];
  page.on("request", (request) => { if (request.url() === cover) requests.push(request); });
  const locked = await page.goto(base + "/posts/cover-only/");
  await page.locator(".password-gate").waitFor({ state: "visible" });
  evidence.protected_cover_deferred = requests.length === 0 && !(await locked.text()).includes("/uploads/cover.png");
  await unlock(page, docs[1], "#post-cover img");
  evidence.protected_cover_loaded = requests.length > 0 && (await page.locator("#post-cover .image-fallback").count()) === 0;

  docs[0].metadata.password = "local-test-changed";
  docs[0].updatedAt = "2026-10-02T00:00:00Z";
  evidence.changed_password_denied = (await page.request.get(image)).status() === 404;
  docs.length = 0;
  evidence.withdrawn_denied = (await page.request.get(image)).status() === 404 && (await page.request.get(cover)).status() === 404;
  for (const [check, result] of Object.entries(evidence)) assert.equal(result, true, check);
  console.log(JSON.stringify(evidence));
} catch (error) {
  console.error("Browser test failed:", error.message);
  evidence.error = error.message;
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
  cms.close();
  await writeFile(safeRoot + "/evidence.json", JSON.stringify(evidence, null, 2));
}
