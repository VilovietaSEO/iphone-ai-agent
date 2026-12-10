import { hotelSourceUrl } from "../imessage/hotel-guide.mjs";

function pageUrl(value) {
  if (!hotelSourceUrl.safeParse(value).success) return;
  return new URL(value).href;
}

const pending = new Set(["pending", "queued", "running", "processing"]);
const failed = new Set(["failed", "unavailable", "error", "blocked"]);
const clean = result => result && !result.error && result.ok !== false && result.success !== false &&
  result.isError !== true && result.partial !== true && result.delivery?.sourceIsError !== true && !failed.has(result.status);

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
        const source = artifacts.get(args.artifactId);
        if (source && result.artifactId === args.artifactId && typeof result.text === "string" && result.text.trim()) readPages.add(source);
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
      if (typeof page.bodyMarkdown === "string" && page.bodyMarkdown.trim()) readPages.add(source);
      else remember(artifacts, page.artifact?.artifactId, source);
    },
    covers(options) {
      return options.every(option => option.sources.every(source => readPages.has(pageUrl(source))));
    },
  };
}
