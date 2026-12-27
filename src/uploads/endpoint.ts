import type { APIRoute } from "astro";
import { getPublishedDocuments, resolvePublishedBody, type CmsDocument } from "../strapi/client";
import { uploadPath, publiclyReferences, referencesMedia } from "./policy.mjs";
import { documentHasSession } from "./session.mjs";
import { siteConfig } from "@/config";
import { hasAdminMediaAccess } from "./admin-media.mjs";

export const prerender = false;
const missing = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

async function canReadMedia(path: string, origins: string[], cookies: string | null) {
  const [posts, series, moments] = await Promise.all([
    getPublishedDocuments("posts"), getPublishedDocuments("series-items"), getPublishedDocuments("moments"),
  ]);
  const secret = process.env.PROTECTED_MEDIA_SESSION_SECRET;
  const allowed = (doc: CmsDocument, kind?: "post" | "moment") =>
    publiclyReferences(doc, path, origins) ||
    (kind && documentHasSession(secret, cookies, doc, kind) && referencesMedia(doc, path, origins));
  const groups = [[posts, "post"], [series, undefined], [moments, "moment"]] as const;
  if (groups.some(([docs, kind]) => docs.some((doc) => allowed(doc, kind)))) return true;

  // Snippets have no independent public URL. Check the expanded selection
  // against the referring document's visibility and session.
  for (const [docs, kind] of groups) {
    for (const doc of docs) {
      if (!doc.body?.includes("@include:")) continue;
      if (allowed({ ...doc, body: await resolvePublishedBody(doc.body) }, kind)) return true;
    }
  }
  return false;
}

const serve: APIRoute = async ({ request }) => {
  const pathname = new URL(request.url).pathname;
  const path = uploadPath(pathname.slice("/uploads/".length));
  const base = process.env.STRAPI_URL;
  if (!path || !base) return missing();
  try {
    const origin = new URL(base).origin;
    const publicOrigin = new URL(siteConfig.site).origin;
    const adminAuthorized = await hasAdminMediaAccess(request, base, path);
    if (!adminAuthorized && !await canReadMedia(path, [origin, publicOrigin], request.headers.get("cookie"))) return missing();
    const upstreamHeaders = new Headers();
    const range = request.headers.get("range");
    if (range && /^bytes=\d*-\d*$/.test(range) && range !== "bytes=-") upstreamHeaders.set("range", range);
    const ifRange = request.headers.get("if-range");
    if (range && ifRange) upstreamHeaders.set("if-range", ifRange);
    const response = await fetch(new URL(path, origin), { method: request.method === "HEAD" ? "HEAD" : "GET", headers: upstreamHeaders, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!response.ok && response.status !== 416) return missing();
    const contentType = response.headers.get("content-type") ?? "application/octet-stream";
    const headers = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    if (adminAuthorized) headers.set("Cross-Origin-Resource-Policy", "same-origin");
    if (/^(?:text\/html|application\/xhtml\+xml)/i.test(contentType)) headers.set("Content-Disposition", "attachment");
    for (const name of ["content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(request.method === "HEAD" || response.status === 416 ? null : response.body, { status: response.status, headers });
  } catch { return missing(); }
};

export const GET = serve;
export const HEAD = serve;
