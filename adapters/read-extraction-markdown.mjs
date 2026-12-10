import { createHash } from "node:crypto";

export async function readExtractionMarkdown({ page, url, call, maxArtifactBytes }) {
  if (page?.url !== url) return;
  if (typeof page.bodyMarkdown === "string" && page.bodyMarkdown.trim()) return page.bodyMarkdown;
  const artifact = page.artifact;
  if (typeof artifact?.artifactId !== "string" || !artifact.artifactId) return;
  const knownSize = artifact.sizeBytes ?? artifact.bytes;
  if (knownSize !== undefined && (!Number.isSafeInteger(knownSize) || knownSize > maxArtifactBytes)) return;

  let offset = 0;
  let total = knownSize;
  const chunks = [];
  while (offset !== null && chunks.length < 20) {
    const part = await call("report_artifact_read", { artifactId: artifact.artifactId, offset, maxBytes: 8000 });
    if (part?.artifactId !== artifact.artifactId || !Number.isSafeInteger(part.totalBytes) || part.totalBytes > maxArtifactBytes ||
        (total !== undefined && part.totalBytes !== total) || typeof part.text !== "string" || !part.text) return;
    total = part.totalBytes;
    const next = offset + Buffer.byteLength(part.text);
    if (part.nextOffset === null ? next !== total : part.nextOffset !== next || next >= total) return;
    chunks.push(part.text);
    offset = part.nextOffset;
  }
  if (offset !== null) return;
  const text = chunks.join("");
  if (typeof artifact.sha256 === "string" && createHash("sha256").update(text).digest("hex") !== artifact.sha256) return;
  let body;
  try { body = JSON.parse(text); } catch { return; }
  if (body?.url === url && typeof body.bodyMarkdown === "string" && body.bodyMarkdown.trim()) return body.bodyMarkdown;
}
