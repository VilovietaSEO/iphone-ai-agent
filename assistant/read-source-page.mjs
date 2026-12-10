import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { readExtractionMarkdown } from "../adapters/read-extraction-markdown.mjs";
import { publicResearchUrl } from "../autonomy/research/research-plan.mjs";

const supported = ["extract_url", "extract_url_status", "report_artifact_read"];
const pending = new Set(["pending", "queued", "running", "processing"]);
const pageLimit = 20;
const markdownLimit = 6000;
const options = z.strictObject({ url: publicResearchUrl.refine(value => {
  const { hostname } = new URL(value);
  return hostname.includes(".") && !/^(?:\d|\[)/u.test(hostname) && !/\.(?:localhost|local|internal|test|example|invalid)$/iu.test(hostname);
}).describe("Exact public page URL found through search or supplied by the owner.") });

export function sourcePageReady(mcp) {
  return supported.every(name => mcp.has?.(name) === true);
}

export function createSourcePageTool({ call, artifacts, scrub, allowed, signal, wait = sleep }) {
  const pages = new Map();
  async function read(url) {
    if (scrub(url) !== url || !allowed(url)) return { error: "Use a public source URL without private data." };
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(24_000)]);
    const invoke = (name, args) => {
      deadline.throwIfAborted();
      return call(name, args, 12_000, deadline);
    };
    let jobId;
    const key = "page-" + randomUUID();
    try {
      let result = await invoke("extract_url", { url, delivery: "inline", idempotencyKey: key, depositToVault: false, preserveMedia: false });
      if (typeof result?.jobId === "string" && /^[a-z\d_-]{1,160}$/iu.test(result.jobId)) jobId = result.jobId;
      for (let poll = 0; jobId && poll < 5 && pending.has(result?.status); poll++) {
        const seconds = result.retryAfterSeconds ?? result.pollAfterSeconds;
        await wait(Number.isFinite(seconds) ? Math.max(1200, seconds * 1000) : 1800, undefined, { signal: deadline });
        result = await invoke("extract_url_status", { jobId });
        if (result?.jobId !== undefined && result.jobId !== jobId) return { error: "The extraction returned a different job." };
      }
      if (pending.has(result?.status)) return { error: "The page extraction is still running.", ...(jobId ? { jobId } : {}) };
      if (result?.status !== "done" || result.error) return { error: "The source provider did not return a completed page." };
      const page = result.result;
      if (page?.url !== url) return { error: "The source receipt does not match the requested page." };
      const artifactId = page.artifact?.artifactId;
      const canOpen = typeof artifactId === "string" && /^[a-z\d:._/-]{8,240}$/iu.test(artifactId) &&
        scrub(artifactId) === artifactId && allowed(artifactId);
      if (canOpen) artifacts.add(artifactId);
      const markdown = await readExtractionMarkdown({ page, url, call: invoke, maxArtifactBytes: 128_000 });
      if (!markdown || !allowed(markdown)) return {
        error: "The provider did not return readable page text in this result.",
        ...(canOpen ? { artifactId } : {}),
      };
      const content = scrub(markdown.trim());
      const title = scrub(typeof page.title === "string" ? page.title : "").slice(0, 180);
      const bounded = Buffer.from(content).subarray(0, markdownLimit).toString("utf8").replace(/\uFFFD$/u, "");
      return { url, ...(allowed(title) && title ? { title } : {}), bodyMarkdown: bounded,
        ...(bounded.length < content.length ? { truncated: true, ...(canOpen ? { artifactId } : {}) } : {}) };
    } catch (error) {
      signal.throwIfAborted();
      if (deadline.aborted) return {
        error: "The page read exceeded the time limit.",
        ...(jobId ? { jobId } : { idempotencyKey: key }),
      };
      return { error: "The source provider could not finish this read.", ...(jobId ? { jobId } : { idempotencyKey: key }) };
    }
  }
  return {
    name: "read_source_page", readOnly: true, schema: options,
    description: "Read the text of one current public page at an exact URL. Use this for facts such as a venue’s official contact or reservation instructions after finding its page. Returns the page’s attributable Markdown without raw HTML. If the read is still running, check its returned jobId with extract_url_status rather than starting it again. If the original job ID is unavailable and you need to retry, reuse the returned idempotencyKey with extract_url. If needed, use the returned artifactId to read more evidence. Use extract_url directly for images, technical page details, or an explicit extraction task.",
    run({ url }) {
      if (!pages.has(url)) {
        if (pages.size >= pageLimit) return { error: "This request has reached the page-read limit. Use the existing source results." };
        pages.set(url, read(url));
      }
      return pages.get(url);
    },
  };
}
