import { createHash } from "node:crypto";
import { version } from "shirones/package.json";
import type { SiteMarkdownRenderer } from "@utils/markdown-processor.mjs";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
  }
  return value;
}
export function contentSourceHash(body: string, metadata: Record<string, unknown>) {
  return createHash("sha256").update(JSON.stringify([body, canonical(metadata)])).digest("hex");
}

// Keep the CMS snapshot format stable while invalidating HTML from older theme plugins.
// This upstream source revision is ahead of the published npm package.
export const rendererId = `shirones@${version}+ca1649d`;
let rendererPromise: Promise<SiteMarkdownRenderer> | undefined;
export async function renderContent(body: string, metadata: Record<string, unknown>) {
  // The Markdown pipeline mutates frontmatter; isolate it and omit credentials.
  const frontmatter = structuredClone(metadata);
  delete frontmatter.password;
  delete frontmatter.migration;
  rendererPromise ??= import("@utils/markdown-processor.mjs").then(({ runtimeMarkdownProcessor }) => runtimeMarkdownProcessor.createRenderer({}));
  const rendered = await (await rendererPromise).render(body, { frontmatter });
  const outputMetadata: Record<string, unknown> = { ...rendered.metadata, renderer: rendererId };
  return { html: rendered.code, metadata: outputMetadata };
}
