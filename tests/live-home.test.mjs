import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";

// Run after `pnpm build`; a unique fixture avoids modifying real content.
test("the rendered homepage reflects changed live data without rebuilding", async () => {
  const dir = await mkdtemp(join(tmpdir(), "shirone-live-test-"));
  const file = join(dir, "posts.json");
  const entries = JSON.parse(await readFile("live-data/posts.json", "utf8"));
  entries[0].title = "Live probe initial title";
  await writeFile(file, JSON.stringify(entries));
  const port = 44000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, ["dist/server/entry.mjs"], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), LIVE_PROBE_FILE: resolve(file) },
    stdio: "ignore",
  });
  try {
    let response;
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error("Astro server exited before readiness");
      try { response = await fetch(`http://127.0.0.1:${port}/`); break; } catch { await delay(100); }
    }
    assert.ok(response, "server did not become ready");
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Live probe initial title/);
    entries[0].title = "Live probe updated title";
    await writeFile(file, JSON.stringify(entries));
    response = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Live probe updated title/);
  } finally {
    child.kill();
    await rm(dir, { recursive: true, force: true });
  }
});

test("published routes update and protected content stays encrypted", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "shirone-routes-test-"));
  const file = join(dir, "posts.json");
  const entries = [
    { slug: "ordinary", title: "Runtime post", body: "Visible body before change\n\n~~~mermaid\ngraph TD\n  A --> B\n~~~", published: "2026-10-01", tags: ["runtime-tag"], category: "Runtime category", alias: "old-article", permalink: "custom-url" },
    { slug: "unlisted", title: "UNLISTED_TITLE", body: "UNLISTED_BODY", published: "2026-10-03", hidden: true, tags: ["UNLISTED_TAG"], category: "UNLISTED_CATEGORY", alias: "/posts/old-unlisted/", permalink: "/notes/unlisted-link/", license: { name: "Custom license", author: "Guest Writer" } },
    { slug: "private", title: "Locked post", image: "/uploads/locked-cover.png", body: "UNIQUE_PRIVATE_ARTICLE_BODY_7744", description: "UNIQUE_PRIVATE_DESCRIPTION_7744", published: "2026-10-02", tags: [], encrypted: true, password: "UNIQUE_PASSWORD_7744", hideHomeContent: true },
  ];
  await writeFile(file, JSON.stringify(entries));
  const port = 44000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, ["dist/server/entry.mjs"], { env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), LIVE_PROBE_FILE: file }, stdio: "ignore" });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error("Astro server exited before readiness");
      try { await fetch(base); break; } catch { await delay(100); }
    }
    for (const route of ["/", "/archive/", "/tags/", "/categories/", "/series/", "/moments/", "/posts/ordinary/", "/posts/old-article/", "/custom-url/", "/rss/", "/atom/", "/rss.xml", "/atom.xml", "/widget-data/calendar.json", "/sitemap-0.xml", "/llms.txt", "/llms-full.txt"]) {
      const response = await fetch(base + route);
      assert.equal(response.status, 200, route);
      const text = await response.text();
      assert.doesNotMatch(text, /UNIQUE_PRIVATE_ARTICLE_BODY_7744|UNIQUE_PRIVATE_DESCRIPTION_7744|UNIQUE_PASSWORD_7744|locked-cover\.png/, route);
      assert.doesNotMatch(text, /UNLISTED_|unlisted-link|old-unlisted/, route);
      if (route === "/sitemap-0.xml") assert.match(text, /\/custom-url\//);
      if (route === "/posts/ordinary/" || route === "/posts/old-article/" || route === "/custom-url/") assert.match(text, /Visible body before change/, route);
    }
    await t.test("album pages render without publishing the scanner metadata", async () => {
      const listing = await fetch(base + "/albums/");
      assert.equal(listing.status, 200);
      const html = await listing.text();
      assert.match(html, /AcgExample/);
      assert.doesNotMatch(html, /HiddenExample/);
      for (const [id, marker] of [["AcgExample", /album-gallery__item/], ["EncryptedExample", /album-detail__gallery--protected/]]) {
        const page = await fetch(base + "/albums/" + id + "/", { redirect: "manual" });
        assert.equal(page.status, 200, id);
        assert.match(await page.text(), marker, id);
        const path = "images/albums/" + id + "/info.json";
        assert.equal((await fetch(base + "/" + path)).status, 404, id);
        await assert.rejects(readFile(join("dist/client", path)), { code: "ENOENT" });
      }
    });
    await t.test("live Markdown and the browser can load the published Mermaid modules", async () => {
      const page = await (await fetch(base + "/posts/ordinary/")).text();
      assert.match(page, /data-mermaid-state="pending"/);
      const assets = await readdir("dist/client/_astro");
      const vendor = assets.find((name) => /^mermaid-\d/.test(name));
      assert.ok(vendor, "missing Mermaid vendor assets");
      const entry = await fetch(`${base}/_astro/${vendor}/mermaid.esm.min.js`);
      assert.equal(entry.status, 200);
      assert.match(entry.headers.get("content-type"), /javascript/);
      const code = await entry.text();
      const chunk = code.match(/["'](\.\/chunks\/[^"']+\.js)["']/)?.[1];
      assert.ok(chunk, "Mermaid should import a .js chunk");
      assert.doesNotMatch(code, /["']\.\/chunks\/[^"']+\.mjs["']/);
      const module = await fetch(new URL(chunk, entry.url));
      assert.equal(module.status, 200);
      assert.match(module.headers.get("content-type"), /javascript/);
      await module.body.cancel();
    });
    for (const path of ["/posts/unlisted/", "/posts/old-unlisted/", "/notes/unlisted-link/"]) {
      const result = await fetch(base + path);
      assert.equal(result.status, 200, path);
      const page = await result.text();
      assert.match(page, /UNLISTED_BODY/, path);
      assert.match(page, /noindex, nofollow/, path);
      assert.match(page, /Custom license/, path);
      assert.match(page, /Guest Writer/, path);
      assert.doesNotMatch(page, /UNIQUE_PASSWORD_7744/, path);
    }
    for (const route of ["/posts/", "/posts/missing/", "/2/"]) {
      assert.equal((await fetch(base + route)).status, 404, route);
    }
    entries[0].permalink = "20261212";
    entries[1].permalink = "/posts/中文直链/";
    await writeFile(file, JSON.stringify(entries));
    for (const [path, content] of [["/20261212/", /Visible body before change/], ["/posts/中文直链/", /UNLISTED_BODY/]]) {
      const result = await fetch(base + path);
      assert.equal(result.status, 200, path);
      assert.match(await result.text(), content, path);
    }
    assert.equal((await fetch(base + "/custom-url/")).status, 404);
    const protectedResponse = await fetch(base + "/posts/private/");
    assert.equal(protectedResponse.status, 200);
    const protectedHtml = await protectedResponse.text();
    assert.doesNotMatch(protectedHtml, /UNIQUE_PRIVATE_ARTICLE_BODY_7744|UNIQUE_PRIVATE_DESCRIPTION_7744|UNIQUE_PASSWORD_7744|locked-cover\.png/);
    for (const route of ["/about/", "/404/"]) {
      const response = await fetch(base + route);
      const body = await response.text();
      assert.doesNotMatch(body, /UNIQUE_PRIVATE_ARTICLE_BODY_7744|UNIQUE_PRIVATE_DESCRIPTION_7744|UNIQUE_PASSWORD_7744/, route);
    }
    entries[0].body = "Visible body after change";
    entries[0].title = "Updated runtime post";
    await writeFile(file, JSON.stringify(entries));
    for (const route of ["/", "/archive/", "/posts/ordinary/"]) {
      const response = await fetch(base + route);
      assert.equal(response.status, 200, route);
      assert.match(await response.text(), /Updated runtime post/, route);
    }
    entries[1].hidden = false;
    await writeFile(file, JSON.stringify(entries));
    const listed = await fetch(base + "/");
    assert.match(await listed.text(), /UNLISTED_TITLE/);
    entries[2].password = "";
    await writeFile(file, JSON.stringify(entries));
    const invalid = await fetch(base + "/posts/private/");
    assert.equal(invalid.status, 500, "encrypted post without password fails closed");
    assert.doesNotMatch(await invalid.text(), /UNIQUE_PRIVATE_ARTICLE_BODY_7744|UNIQUE_PRIVATE_DESCRIPTION_7744/);
  } finally { child.kill(); await rm(dir, { recursive: true, force: true }); }
});
