import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createSourcePageTool } from "./read-source-page.mjs";

const url = "https://restaurant.example.org/reservations";
const artifactId = "extract-url-job-x/page.json";
const contact = "Call the front desk for reservations.";

function reader(overrides = {}) {
  return createSourcePageTool({
    call: assert.fail,
    artifacts: new Set(),
    scrub: text => text,
    allowed: () => true,
    signal: new AbortController().signal,
    wait: async () => {},
    ...overrides,
  });
}

test("completes an exact extraction and uses the owner's retained report without showing raw HTML", async () => {
  const calls = [];
  const artifacts = new Set();
  const bytes = JSON.stringify({ url, bodyHtml: "<script>never use</script>", bodyMarkdown: contact });
  const title = "Venue reservations";
  const offset = bytes.indexOf(contact);
  const tool = reader({ artifacts, async call(name, args, timeout, signal) {
    calls.push(name);
    assert.equal(timeout, 12_000);
    assert.equal(signal.aborted, false);
    if (name === "extract_url") {
      assert.equal(args.url, url);
      assert.equal(args.depositToVault, false);
      assert.equal(args.preserveMedia, false);
      assert.match(args.idempotencyKey, /^page-/u);
      return { status: "pending", jobId: "src-job" };
    }
    if (name === "extract_url_status") {
      assert.deepEqual(args, { jobId: "src-job" });
      return { status: "done", result: { url, title, artifact: {
        artifactId, sizeBytes: Buffer.byteLength(bytes), sha256: createHash("sha256").update(bytes).digest("hex"),
      } } };
    }
    assert.equal(name, "report_artifact_read");
    assert.equal(args.artifactId, artifactId);
    const text = args.offset === 0 ? bytes.slice(0, offset) : bytes.slice(offset);
    return { artifactId, text, totalBytes: Buffer.byteLength(bytes), nextOffset: args.offset === 0 ? offset : null };
  } });
  assert.deepEqual(await tool.run({ url }), { url, title, bodyMarkdown: contact });
  assert.deepEqual(await tool.run({ url }), { url, title, bodyMarkdown: contact });
  assert.deepEqual([...artifacts], [artifactId]);
  assert.deepEqual(calls, ["extract_url", "extract_url_status", "report_artifact_read", "report_artifact_read"]);
});

test("keeps a pending receipt, verifies source identity and bounds or withholds the returned text", async () => {
  for (const proof of [
    { response: { status: "pending", jobId: "known" }, expected: { error: "The page extraction is still running.", jobId: "known" } },
    { response: { status: "done", result: { url: "https://other.example.org", bodyMarkdown: contact } },
      expected: { error: "The source receipt does not match the requested page." } },
    { response: { status: "done", result: { url, bodyMarkdown: "é".repeat(3600) } },
      expected: { url, bodyMarkdown: "é".repeat(3000), truncated: true } },
    { response: { status: "done", result: { url, bodyMarkdown: "private runtime marker" } },
      expected: { error: "The provider did not return readable page text in this result." } },
  ]) {
    const tool = reader({ allowed: value => !value.includes("private runtime marker"), call: async () => proof.response });
    assert.deepEqual(await tool.run({ url }), proof.expected);
  }
  const tool = reader();
  for (const endpoint of ["http://127.0.0.1", "https://customer:password@example.org", "https://name.internal"]) {
    assert.equal(tool.schema.safeParse({ url: endpoint }).success, false);
  }
});
