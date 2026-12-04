import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readJudgement, viewMessages } from "./ask-about-views.mjs";
import { checkPreview, readableAddress } from "./check-preview.mjs";
import { findChrome, launchChrome, macChrome } from "./launch-chrome.mjs";
import { problemsFrom } from "./measure-page.mjs";
import { chooseViews, views } from "./preview-views.mjs";
import { previewTools } from "./preview-tool.mjs";
import { startStaticPreview, startPreviewDenyProxy } from "./project-preview-server.mjs";

const clean = { status: 200, title: "Page", schemeApplied: "light", sideScroll: 0, wideElements: [], pictures: 2, brokenPictures: 0, smallTargets: 0,
  hasViewportTag: true, pageHeight: 1200, shownHeight: 1200, failedRequests: [], consoleErrors: [] };
const answer = { matchesRequest: "yes", problems: [], summary: "It reads well." };

function fakeBrowser(measures = {}) {
  const handlers = new Map();
  let sessions = 0;
  const schemeOf = new Map();
  return {
    on: (method, handler) => handlers.set(method, [...(handlers.get(method) ?? []), handler]),
    close: async () => {},
    async send(method, params, sessionId) {
      if (method === "Target.createTarget") return { targetId: "t" };
      if (method === "Target.attachToTarget") return { sessionId: `s${++sessions}` };
      if (method === "Emulation.setEmulatedMedia") schemeOf.set(sessionId, params.features[0].value);
      if (method === "Page.navigate") {
        queueMicrotask(() => {
          for (const handler of handlers.get("Network.responseReceived") ?? []) handler({ type: "Document", response: { status: 200, url: params.url } }, sessionId);
          for (const handler of handlers.get("Page.loadEventFired") ?? []) handler({}, sessionId);
        });
        return {};
      }
      if (method === "Runtime.evaluate") return params.returnByValue && /pageHeight/.test(params.expression)
        ? { result: { value: { title: "Page", schemeApplied: schemeOf.get(sessionId), sideScroll: 0, wideElements: [], pictures: 2, brokenPictures: 0, smallTargets: 0, hasViewportTag: true, pageHeight: 1200, ...measures } } }
        : { result: { value: true } };
      if (method === "Page.captureScreenshot") return { data: Buffer.from("jpeg").toString("base64") };
      return {};
    },
  };
}

test("only a public https address is opened", () => {
  assert.equal(readableAddress("https://site-abc.vercel.app/page"), "https://site-abc.vercel.app/page");
  for (const bad of ["http://example.com", "https://localhost/x", "https://192.168.1.5/", "https://[::1]/", "https://intranet/", "https://printer.local/", "https://user:pw@example.com/", "file:///etc/passwd", "nonsense"]) {
    assert.equal(readableAddress(bad), null, bad);
  }
  assert.equal(readableAddress("http://127.0.0.1:8080/", { allowLocal: true }), "http://127.0.0.1:8080/");
});

test("the four views are defined once and the schemes can be narrowed", () => {
  assert.deepEqual(views.map(view => view.name), ["phone-light", "phone-dark", "desktop-light", "desktop-dark"]);
  assert.deepEqual(chooseViews(["dark"]).map(view => view.name), ["phone-dark", "desktop-dark"]);
  assert.equal(chooseViews().length, 4);
});

test("measured faults are named per view and a clean page names none", () => {
  const [phone] = views;
  assert.deepEqual(problemsFrom(phone, clean), []);
  const found = problemsFrom(phone, { ...clean, sideScroll: 120, wideElements: ["div.hero"], brokenPictures: 1, smallTargets: 3, hasViewportTag: false, schemeApplied: "dark", status: 404, consoleErrors: ["boom"] });
  assert.equal(found.length, 7);
  assert.ok(found.every(line => line.startsWith("phone-light: ")));
  assert.ok(found.some(line => line.includes("120 px") && line.includes("div.hero")));
  assert.equal(problemsFrom(views[2], { ...clean, smallTargets: 5, hasViewportTag: false }).length, 0, "tap size and the viewport tag are phone checks");
});

test("the model is shown every view as a picture with the request, and its answer is read strictly", () => {
  const messages = viewMessages({ request: "A calm page for a dentist, teal.", captures: [{ view: views[0], measures: { ...clean, pageHeight: 6000, shownHeight: 4000 }, jpeg: Buffer.from("abc") }] });
  const parts = messages[0].content;
  assert.ok(parts[0].text.includes("A calm page for a dentist, teal."));
  assert.ok(parts.some(part => part.type === "text" && part.text.includes("first 4000 px")));
  assert.ok(parts.some(part => part.type === "image_url" && part.image_url.url.startsWith("data:image/jpeg;base64,")));
  assert.deepEqual(readJudgement(`Here: ${JSON.stringify(answer)}`), answer);
  assert.equal(readJudgement("looks fine"), null);
  assert.equal(readJudgement(JSON.stringify({ ...answer, matchesRequest: "maybe" })), null);
});

test("a page that measures clean and is judged right comes back clean, with the views named", async () => {
  const seen = [];
  const result = await checkPreview({ settleMs: 0, address: "https://a.example.com/", request: "dentist", launch: async () => fakeBrowser(),
    complete: async messages => { seen.push(messages); return { content: JSON.stringify(answer) }; } });
  assert.equal(result.clean, true);
  assert.deepEqual(result.checkedViews, ["phone-light", "phone-dark", "desktop-light", "desktop-dark"]);
  assert.equal(seen[0][0].content.filter(part => part.type === "image_url").length, 4);
});

test("side scroll, a request that is not met and an unreadable answer each keep the page from coming back clean", async () => {
  const wide = await checkPreview({ settleMs: 0, address: "https://a.example.com/", launch: async () => fakeBrowser({ sideScroll: 90 }), complete: async () => ({ content: JSON.stringify({ ...answer, matchesRequest: "no request given" }) }) });
  assert.equal(wide.clean, false);
  assert.ok(wide.measuredProblems.some(line => line.includes("scrolls sideways")));
  const off = await checkPreview({ settleMs: 0, address: "https://a.example.com/", request: "x", launch: async () => fakeBrowser(), complete: async () => ({ content: JSON.stringify({ matchesRequest: "partly", problems: [{ view: "phone-dark", what: "text is cut off" }], summary: "s" }) }) });
  assert.equal(off.clean, false);
  assert.deepEqual(off.seenProblems, ["phone-dark: text is cut off"]);
  const blind = await checkPreview({ settleMs: 0, address: "https://a.example.com/", launch: async () => fakeBrowser(), complete: async () => { throw new Error("down"); } });
  assert.equal(blind.clean, false);
  assert.equal(blind.matchesRequest, "not checked");
  assert.match(blind.howItReads, /could not be looked at/);
});

test("the tool refuses a private address and says so when no browser is available", async () => {
  const [tool] = previewTools({ complete: async () => ({ content: "" }), chrome: "/nowhere/chrome" });
  assert.equal(tool.name, "page_preview_check");
  assert.match((await tool.run({ url: "http://example.com" })).error, /public https address/);
  assert.match((await tool.run({ url: "https://example.com/" })).error, /not looked at/);
});

test("a local project preview drives a browser and reports the checks at both widths", { timeout: 60_000 }, async t => {
  const executable = await findChrome(process.env.AA_TEST_CHROME ?? macChrome);
  if (!executable) { t.skip("Infrastructure: Chrome unavailable."); return; }
  const root = await realpath(await mkdtemp(join(tmpdir(), "aa-local-site-preview-")));
  try {
    await writeFile(join(root, "index.html"), `<meta name="viewport" content="width=device-width"><title>Test preview</title>
      <input id="name" aria-label="Name"><button id="run" type="button">Show</button><output id="result"></output>
      <script>document.querySelector('#run').onclick = () => {
        document.querySelector('#result').textContent = 'Hello ' + document.querySelector('#name').value;
      };</script>`);
    const server = await startStaticPreview(root);
    const proxy = await startPreviewDenyProxy();
    try {
      const result = await checkPreview({ address: server.origin + "/", previewOrigin: server.origin,
        schemes: ["light"], settleMs: 0, complete: async () => ({ content: JSON.stringify(answer) }),
        launch: options => launchChrome({ executable, ...options, previewNetwork: { origin: server.origin, proxy: proxy.address } }), actions: [
          { type: "fill", selector: "#name", text: "sample" },
          { type: "key", key: "Tab" },
          { type: "expect-focus", selector: "#run" },
          { type: "click", selector: "#run" },
          { type: "expect-text", selector: "#result", text: "Hello sample" },
        ] });
      assert.deepEqual(result.checkedViews, ["phone-light", "desktop-light"]);
      for (const checks of Object.values(result.interactionChecks)) assert.deepEqual(checks.map(check => check.passed), [true, true, true, true, true]);
    } finally { await Promise.all([server.close(), proxy.close()]); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("in a real browser the example page renders in both schemes and a wide page is caught", { timeout: 90_000 }, async t => {
  if (!await findChrome(process.env.AA_TEST_CHROME ?? macChrome)) { t.skip("Infrastructure: Chrome unavailable."); return; }
  const example = new URL("../skills/vanilla-page-design/examples/field-guide/", import.meta.url);
  const server = createServer(async (request, response) => {
    const path = request.url === "/wide" ? null : new URL(request.url === "/" ? "index.html" : request.url.slice(1), example);
    if (!path) { response.setHeader("content-type", "text/html"); response.end('<meta name="viewport" content="width=device-width"><title>Wide</title><div style="width:900px;height:40px;background:#333">wide</div>'); return; }
    try {
      const body = await readFile(path);
      response.setHeader("content-type", { html: "text/html", css: "text/css", js: "text/javascript", png: "image/png" }[path.pathname.split(".").pop()] ?? "text/plain");
      response.end(body);
    } catch { response.statusCode = 404; response.end("no"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const executable = process.env.AA_TEST_CHROME ?? macChrome;
  const profile = await mkdtemp(join(tmpdir(), "aa-preview-test-"));
  try {
    const run = address => checkPreview({ address, allowLocal: true, schemes: ["dark"], complete: async () => ({ content: JSON.stringify({ ...answer, matchesRequest: "no request given" }) }),
      launch: options => launchChrome({ executable, ...options }) });
    const good = await run(`${base}/`);
    assert.deepEqual(good.checkedViews, ["phone-dark", "desktop-dark"]);
    assert.equal(good.measures["phone-dark"].sideScroll, 0, good.measuredProblems.join("; "));
    assert.ok(good.measures["phone-dark"].pageHeight > 600);
    const wide = await run(`${base}/wide`);
    assert.ok(wide.measuredProblems.some(line => line.startsWith("phone-dark: the page scrolls sideways")), wide.measuredProblems.join("; "));
    assert.equal(wide.clean, false);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(profile, { recursive: true, force: true });
  }
});
