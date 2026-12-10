import { hotelSourceUrl } from "../imessage/hotel-guide.mjs";

function pageUrl(value) {
  if (!hotelSourceUrl.safeParse(value).success) return;
  return new URL(value).href;
}

const pending = new Set(["pending", "queued", "running", "processing"]);
const failed = new Set(["failed", "unavailable", "error", "blocked"]);
const clean = result => result && !result.error && result.ok !== false && result.success !== false &&
  result.isError !== true && result.partial !== true && result.delivery?.sourceIsError !== true && !failed.has(result.status);

const hasBody = page => clean(page) && typeof page.bodyMarkdown === "string" && page.bodyMarkdown.trim();

function readReport(report, args, result) {
  const offset = args.offset ?? 0;
  const size = result.totalBytes;
  if (result.artifactId !== args.artifactId || typeof result.text !== "string" ||
      !Number.isSafeInteger(size) || size < 1 || !Number.isSafeInteger(offset) || offset < 0) return false;
  const end = offset + Buffer.byteLength(result.text);
  if (end <= offset || end > size || result.nextOffset !== (end < size ? end : null)) return false;
  if (report.totalBytes !== undefined && report.totalBytes !== size) return false;

  // Provider reports include metadata and raw HTML before the Markdown body.
  // Require the actual JSON field and readable content, even for a large report.
  const window = (offset === report.nextOffset ? report.suffix : "") + result.text;
  report.totalBytes = size;
  report.nextOffset = result.nextOffset;
  report.suffix = window.slice(-96);
  const body = window.match(/(?:^|[,\{])\s*"bodyMarkdown"\s*:\s*"((?:[^"\\]|\\.)*)/u)?.[1];
  return Boolean(body && /[\p{L}\p{N}]/u.test(body.replace(/\\(?:[nrt]|u[\da-f]{4})/giu, "")));
}

export function createHotelSourceReads() {
  const jobs = new Map();
  const artifacts = new Map();
  const readPages = new Set();
  const remember = (map, id, url) => {
    if (typeof id === "string" && id.length <= 240 && (map.size < 32 || map.has(id))) map.set(id, url);
  };

  return {
    observe(name, args, result) {
      if (!clean(result)) return;
      if (name === "report_artifact_read" || name === "artifact_read") {
        const report = artifacts.get(args.artifactId);
        if (report && !readPages.has(report.url) && readReport(report, args, result)) readPages.add(report.url);
        return;
      }
      if (name !== "extract_url" && name !== "extract_url_status") return;
      const requested = name === "extract_url" ? pageUrl(args.url) : jobs.get(args.jobId);
      if (!requested) return;
      if (pending.has(result.status)) {
        remember(jobs, result.jobId, requested);
        return;
      }
      const page = result.result ?? result;
      if (!clean(page) || pending.has(page.status)) return;
      const source = page.url === undefined ? requested : pageUrl(page.url);
      if (!source) return;
      if (hasBody(page)) readPages.add(source);
      else if (!artifacts.has(page.artifact?.artifactId)) remember(artifacts, page.artifact?.artifactId, { url: source });
    },
    covers(options) {
      return options.every(option => option.sources.every(source => readPages.has(pageUrl(source))));
    },
  };
}
