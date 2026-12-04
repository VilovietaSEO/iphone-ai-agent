import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chartHtml, chartSchema } from "../charts/chart.mjs";
import { createCloud } from "./create-cloud.mjs";
import { loadSkill, skillCatalog } from "../skill-system/skills.mjs";
import { createAssistant } from "../assistant/create-assistant.mjs";

const draft = {
  provider: "github-pages", slug: "fixture-guide", title: "A source guide",
  description: "An independent guide to the source material.",
  sourceProperty: { label: "The source property", url: "https://example.com/guide" },
  sections: [
    { heading: "First decision", body: "Compare the two choices.", source: "https://example.com/guide#first" },
    { heading: "Second decision", body: "Read the directions.", source: "https://example.com/guide#second" },
  ],
  noncommercial: true,
};
const missing = () => Object.assign(new Error("Missing repository"), { stderr: "gh: Not Found (HTTP 404)" });
const draftTool = cloud => cloud.tools.find(tool => tool.name === "stage_static_site");

test("a background goal gets GitHub and Vercel discovery without getting the publishing draft tool", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-cloud-discovery-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cloud = createCloud({ root, githubOwner: "Owner", vercelScope: "fixture-team",
    command: async () => JSON.stringify({ projects: [
      { id: "a", name: "Guide", domains: ["guide.example.com"], repository: "Owner/guide", productionBranch: "release" },
      { id: "b", name: "Other", domains: ["other.example.com"] },
    ] }) });
  const search = cloud.tools.find(tool => tool.name === "vercel_search");
  const found = await search.run(search.schema.parse({ url: "https://guide.example.com/article/" }));
  assert.deepEqual(found.projects.map(({ repository, productionBranch }) => [repository, productionBranch]), [["Owner/guide", "release"]]);
  const state = { history: [], tasks: [], zone: "America/Denver" };
  const offered = new Set();
  const assistant = createAssistant({ cloud, statePath: "fixture", mcp: { reads: [] },
    complete: async (_messages, tools) => {
      for (const tool of tools) offered.add(tool.function.name);
      return { content: "Discovery finished." };
    } });
  await assistant.run(state, { title: "Find the guide", category: "goal", details: "Locate its repository.", nextAt: Date.now() });
  assert.ok(offered.has("github_search"));
  assert.ok(offered.has("vercel_search"));
  assert.ok(!offered.has("stage_static_site"));
});

const staleBody = html => html.replace(draft.sections[0].body, "This is a stale body.");
const readbackCases = [
  { name: "exact public HTML", body: html => html, reads: 1, verified: true },
  { name: "CRLF line endings", body: html => html.replace(/\n/g, "\r\n"), reads: 1, verified: true },
  { name: "stale body with matching metadata", body: staleBody, reads: 12, verified: false },
  { name: "stale body followed by current HTML", body: (html, read) => read === 1 ? staleBody(html) : html,
    reads: 2, verified: true },
  { name: "matching body with noindex header", body: html => html, headers: { "x-robots-tag": "noindex" },
    reads: 12, verified: false },
];

for (const fixture of readbackCases) {
  test(`publishes once and verifies the served HTML with ${fixture.name}`, async t => {
    const root = await mkdtemp(join(tmpdir(), "aa-cloud-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const actions = [];
    const readbacks = [];
    const waits = [];
    const folder = join(root, "github-pages-fixture-guide");
    const publishedUrl = "https://owner.github.io/fixture-guide/";
    let stagedHtml;
    const cloud = createCloud({
      root, githubOwner: "Owner", vercelScope: "fixture-team",
      command: async (_provider, args) => {
        actions.push(args);
        if (args.includes(".login")) return "Owner";
        if (args.includes(".full_name")) throw missing();
        if (args.includes(".default_branch")) return "main";
        return "";
      },
      sleep: async milliseconds => { waits.push(milliseconds); },
      request: async (url, options) => {
        readbacks.push({ url, redirect: options.redirect, actionCount: actions.length });
        return new Response(fixture.body(stagedHtml, readbacks.length), { headers: fixture.headers });
      },
    });
    assert.equal((await draftTool(cloud).run(draft)).status, "staged");
    assert.equal(actions.length, 0);
    stagedHtml = await readFile(join(folder, "index.html"), "utf8");
    assert.ok(stagedHtml.includes(draft.sections[0].body));

    const message = await cloud.publish("github-pages", draft.slug);
    const expectedMessage = fixture.verified ? "Published and verified."
      : "The provider accepted the publish. I couldn’t verify the public page yet.";
    assert.equal(message, `${expectedMessage}\n\n${publishedUrl}`);
    const receipt = JSON.parse(await readFile(join(folder, "publish-receipt.json"), "utf8"));
    assert.deepEqual(receipt, { url: publishedUrl, verified: fixture.verified, at: receipt.at });
    assert.equal(new Date(receipt.at).toISOString(), receipt.at);
    const submitted = await readFile(join(folder, "site.b64"), "utf8");
    assert.equal(Buffer.from(submitted, "base64").toString("utf8"), stagedHtml);
    assert.ok(actions.some(args => args.includes("--public") && args.includes("Owner/fixture-guide")));
    assert.equal(actions.filter(args => args.includes("--method") && args.includes("PUT")).length, 1);
    assert.equal(actions.filter(args => args.includes("--method") && args.includes("POST")).length, 1);
    assert.ok(actions.at(-1).includes("source[branch]=main") && actions.at(-1).includes("source[path]=/"));
    assert.ok(actions.every(args => !args.includes("--force") && !args.includes("delete")));
    assert.deepEqual(readbacks, Array.from({ length: fixture.reads }, () => ({
      url: publishedUrl, redirect: "manual", actionCount: actions.length,
    })));
    assert.deepEqual(waits, Array(fixture.reads - 1).fill(10_000));
  });
}

test("leaves existing repositories and Pro Vercel teams alone", async () => {
  const root = await mkdtemp(join(tmpdir(), "aa-cloud-"));
  try {
    let calls = 0;
    const cloud = createCloud({
      root, githubOwner: "Owner", vercelScope: "fixture-team",
      command: async (_provider, args) => {
        calls++;
        if (args.includes(".login")) return "Owner";
        if (args.includes(".full_name")) return "Owner/fixture-guide";
        if (args[0] === "verified-team") return '{"plan":"pro"}';
        assert.fail("No mutation should have been called");
      },
      request: async () => assert.fail("No verification should have been called"),
    });
    await draftTool(cloud).run(draft);
    assert.match(await cloud.publish("github-pages", draft.slug), /already exists/);
    const staged = await draftTool(cloud).run({ ...draft, provider: "vercel" });
    assert.equal(staged.vercelPlan, "pro");
    assert.match(await cloud.publish("vercel", draft.slug), /Hobby/);
    assert.equal(calls, 4);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reads the original Data Viz guidance and blocks skill path traversal", async () => {
  const page = await loadSkill.run({ skill: "data-viz" });
  assert.match(page.guidance, /Data Viz/);
  assert.ok(page.guidance.includes("## Final Verification"));
  assert.equal(page.nextPage, undefined);
  assert.match((await loadSkill.run({ skill: "data-viz", resource: "examples/line-chart/README.md" })).guidance, /line chart/i);
  assert.ok((await loadSkill.run({ skill: "data-viz", resource: "../cloud-site/SKILL.md" })).error);
});

test("keeps chart labels as text and includes all values and a PNG control", () => {
  const data = chartSchema.parse({ title: "Plot </script><script>alert(1)</script>", subtitle: "January and February",
    unit: "hours", sourceLabel: "Test source", source: "https://example.com", type: "line",
    values: [{ label: "Jan", value: 4 }, { label: "Feb", value: 7 }],
  });
  const html = chartHtml(data);
  assert.ok(!html.includes("</script><script>alert"));
  assert.match(html, /<td>Jan<\/td><td class="value">4<\/td>/);
  assert.match(html, /Download the PNG/);
});

test("advertises skill descriptions, loads the full selected skill, and exposes its chart tool", async () => {
  const catalog = await skillCatalog();
  assert.equal(catalog.length, 42);
  let round = 0;
  const state = { history: [], tasks: [], zone: "America/Denver" };
  const assistant = createAssistant({ statePath: "fixture", mcp: { reads: [] },
    complete: async (messages, tools) => {
      for (const { name, description } of catalog) {
        assert.ok(messages[1].content.includes(name));
        assert.ok(messages[1].content.includes(description.replace(/\s+/g, " ")));
      }
      const names = tools.map(item => item.function.name);
      if (round++ === 0) {
        assert.ok(names.includes("load_skill"));
        assert.ok(!names.includes("make_data_visualization"));
        assert.doesNotMatch(JSON.stringify(messages), /## Final Verification/);
        return { tool_calls: [{ id: "activate", type: "function", function: {
          name: "load_skill", arguments: '{"skill":"data-viz"}',
        } }] };
      }
      assert.ok(names.includes("make_data_visualization"));
      const loaded = JSON.parse(messages.find(item => item.role === "tool").content);
      assert.ok(loaded.guidance.includes("## Final Verification"));
      assert.ok(loaded.guidance.includes("## Wrap-Up"));
      assert.doesNotMatch(loaded.guidance, /## Authority and Capability Ownership/);
      return { content: "Ready to visualize the comparison." };
    },
  });
  assert.match(await assistant.reply(state, "Show how monthly revenue changed so I can compare it at a glance."), /Ready/);
  assert.equal(round, 2);
});

test("a slash invocation supplies the full named skill in the first model request", async () => {
  const state = { history: [], tasks: [], zone: "America/Denver" };
  const assistant = createAssistant({ statePath: "fixture", mcp: { reads: [] },
    complete: async (messages, tools) => {
      const loaded = JSON.parse(messages.find(item => item.role === "tool").content);
      assert.equal(loaded.skill, "data-viz");
      assert.ok(loaded.guidance.includes("## Final Verification"));
      assert.ok(tools.some(item => item.function.name === "make_data_visualization"));
      return { content: "Loaded." };
    },
  });
  assert.equal(await assistant.reply(state, "/data-viz What do you need for this?"), "Loaded.");
});
