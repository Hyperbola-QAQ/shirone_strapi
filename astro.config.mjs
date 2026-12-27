import { glob, mkdir, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import shirones from "shirones";
import node from "@astrojs/node";

// The album scanner needs info.json, but the browser only needs the photos.
function privateAlbumMetadata() {
  let serverDir;
  return {
    name: "private-album-metadata",
    hooks: {
      "astro:config:done": ({ config }) => {
        serverDir = fileURLToPath(config.build.server);
      },
      "astro:server:setup": ({ server }) => {
        server.middlewares.use((req, res, next) => {
          let path;
          try {
            path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
          } catch {
            return next();
          }
          if (!/\/images\/albums\/[^/]+\/info\.json$/i.test(path)) return next();
          res.writeHead(404).end();
        });
      },
      "astro:build:done": async ({ dir }) => {
        const clientDir = fileURLToPath(dir);
        for await (const file of glob("images/albums/*/info.json", { cwd: clientDir })) {
          const target = join(serverDir, file);
          await mkdir(dirname(target), { recursive: true });
          await rename(join(clientDir, file), target);
        }
      },
    },
  };
}

export default defineConfig({
  adapter: node({ mode: "standalone" }),
  integrations: [
    privateAlbumMetadata(),
    {
      name: "shirone-strapi-endpoints",
      hooks: {
        "astro:config:setup": ({ injectRoute }) => {
          for (const extension of ["png", "jpg", "jpeg", "webp", "avif", "gif", "svg", "mp4", "webm", "mp3", "ogg", "wav", "pdf"]) {
            injectRoute({ pattern: `/uploads/[...path].${extension}`, entrypoint: new URL("./src/uploads/endpoint.ts", import.meta.url), prerender: false });
          }
          injectRoute({ pattern: "/api/protected-media/session", entrypoint: new URL("./src/uploads/session-endpoint.ts", import.meta.url), prerender: false });
          injectRoute({ pattern: "/api/internal/render", entrypoint: new URL("./src/strapi/render-endpoint.ts", import.meta.url), prerender: false });
          injectRoute({ pattern: "/api/search", entrypoint: new URL("./src/search/endpoint.ts", import.meta.url), prerender: false });
          for (const pattern of ["/sitemap-index.xml", "/sitemap-0.xml"]) {
            injectRoute({ pattern, entrypoint: new URL("./src/sitemap/endpoint.ts", import.meta.url), prerender: false });
          }
        },
      },
    },
    shirones({ pagefind: false, excludeRoutes: ["/[...permalink]"] }),
  ],
});
