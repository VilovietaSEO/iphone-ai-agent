import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, mkdtemp, open, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

const repository = "VilovietaSEO/iphone-ai-agent";
const github = `https://github.com/${repository}`;
const api = `https://api.github.com/repos/${repository}`;
const site = "https://iphoneagent.ai";
const archiveLimit = 16 * 1024 * 1024;
const manifestLimit = 128 * 1024;
const digest = input => createHash("sha256").update(input).digest("hex");
const sha256 = z.string().regex(/^[a-f0-9]{64}$/).refine(value => !/^0+$/.test(value));
const revision = z.string().regex(/^[a-f0-9]{40}$/).refine(value => !/^0+$/.test(value));
const version = z.string().regex(/^(?:0|[1-9]\d{0,6})\.(?:0|[1-9]\d{0,6})\.(?:0|[1-9]\d{0,6})$/);
const yes = z.literal(true);
const count = z.int().nonnegative();
const exact = z.strictObject;
const keyed = (names, schema) => exact(Object.fromEntries(names.map(name => [name, schema])));

const runtimeFiles = [
  "ambient-context.mjs", "approval-adapter.mjs", "broker.mjs", "computer-use.mjs", "guest-program.mjs",
  "life-queue.mjs", "life-workspace.mjs", "local-profile.mjs", "local-runtime.mjs", "macos-computer-use.swift",
  "messages-continuation.mjs", "remote-runtime.mjs", "run-contract.mjs", "run-store.mjs", "skill-install.mjs",
  "thorbit-packages.mjs", "workspace-operations.mjs",
].map(file => `harness/${file}`);
const applicationFiles = [
  "main.mjs", "imessage/worker.mjs", "assistant/create-assistant.mjs",
  "permission/permission-router.mjs", "skill-system/skills.mjs", "package.json", "npm-shrinkwrap.json",
];
const skills = [
  "thorbit", "database-v2", "local-onpage-v2", "semantic-html", "advanced-seo-audit-v2",
  "internal-linking-v2", "interactive-elements",
];
const observations = [
  "owner-messages", "mac-mini-messages", "mac-mini-runtime", "mac-mini-desktop",
  "provider", "clean-package", "chromium", "webkit",
];
const receiptPath = /^receipts\/(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*\.json$/;
const artifactPath = /^artifacts\/(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*\.(?:json|log|md|png|html|txt)$/;
const receiptSchema = exact({
  observer: z.enum(observations),
  file: z.string().max(180).regex(receiptPath),
  sha256,
  observedAt: z.iso.datetime(),
});
const receipt = observer => receiptSchema.extend({ observer: z.literal(observer) });
const mini = receipt("mac-mini-runtime");
const gui = receipt("mac-mini-desktop");
const compare = exact({ publicSha256: sha256, installedSha256: sha256 });
const observedMessage = observer => exact({ request: sha256, reply: sha256, proof: receipt(observer) });
const conversation = exact({
  directChat: sha256,
  owner: observedMessage("owner-messages"),
  mini: observedMessage("mac-mini-messages"),
  firstReplyMs: count,
  finalReplyMs: count,
});
const permission = (decision, effects) => exact({
  decision: z.literal(decision), effects: z.literal(effects),
  operation: sha256, approval: receipt("mac-mini-messages"), effect: gui,
});
const desktopSession = exact({
  state: z.literal("verified"), session: sha256, opened: yes, visibleResult: yes, inventory: gui, effect: gui,
});
const optionalApp = z.discriminatedUnion("state", [
  desktopSession,
  exact({ state: z.literal("not-installed"), inventory: gui }),
]);
const clipboardObservation = exact({ operation: sha256, proof: gui });
const languageRun = exact({ backend: z.literal("local"), outputMatched: yes, proof: mini });
const releasedRender = observer => exact({ rendered: yes, htmlSha256: sha256, proof: receipt(observer) });
const installedManifest = exact({
  deployedFrom: revision, workerRunning: yes, watcherRunning: yes, helperSha256: sha256,
  common: keyed(runtimeFiles, compare),
  overlay: keyed(applicationFiles, compare),
});

const liveEvidence = exact({
  schema: z.literal("harness-live-release/v1"),
  mode: z.enum(["live", "synthetic"]),
  mac: installedManifest.extend({ manifest: mini }),
  messages: exact({
    ordinary: conversation,
    sameChatApproval: conversation.extend({ operation: sha256 }),
    parallelWhileHeld: conversation.extend({ unrelatedReplyBeforeApprovalRelease: yes }),
  }),
  desktop: exact({
    safari: desktopSession, chrome: desktopSession, opera: optionalApp, operaGx: optionalApp,
  }),
  clipboard: exact({
    approved: clipboardObservation.extend({ fixtureSha256: sha256, observedSha256: sha256 }),
    denied: clipboardObservation.extend({ reads: z.literal(0) }),
  }),
  permissions: exact({
    approved: permission("approved", 1),
    declined: permission("declined", 0),
    revoked: permission("revoked", 0),
    locked: permission("locked", 0),
  }),
  runtimes: keyed(["javascript", "typescript", "python"], languageRun),
  skills: exact({
    installed: keyed(skills, exact({ revision: sha256, proof: mini })),
    dataViz: exact({ count: z.literal(1), beforeRevision: sha256, afterRevision: sha256, proof: mini }),
    reference: exact({ skill: z.enum(skills), revision: sha256, readBack: yes, proof: mini }),
    script: z.discriminatedUnion("state", [
      exact({ state: z.literal("verified"), skill: z.enum(skills), revision: sha256, executed: yes, resultMatched: yes, proof: mini }),
      exact({ state: z.literal("blocked"), skill: z.enum(skills), revision: sha256, executed: z.literal(false),
        reason: z.literal("remote-validation-unavailable"), proof: mini }),
    ]),
  }),
  database: exact({
    applicationId: z.literal(1129338418),
    migrations: z.array(exact({ version: z.int().min(1).max(8), sha256 })).length(8),
    integrity: z.literal("ok"),
    reopened: yes,
    databaseLocation: sha256, notesLocation: sha256, proof: mini,
  }),
  workspace: exact({
    item: sha256, applied: z.literal(1), duplicateChecked: yes, restartChecked: yes, ownerStateMatched: yes, proof: mini,
  }),
  context: exact({
    ordinaryHarnessTools: z.literal(0), clipboardWithoutConsent: z.literal(0),
    intermediateOutputExcluded: yes, finalOutputBounded: yes, proof: mini,
  }),
  remote: z.discriminatedUnion("state", [
    exact({ state: z.literal("not-configured"), reason: z.enum(["no-provider-binding", "no-approved-template"]), proof: mini }),
    exact({
      state: z.literal("verified"), backend: z.literal("e2b"), syntheticInputOnly: yes, outputMatched: yes,
      desktopUnavailable: yes, terminated: yes, sandbox: sha256, run: receipt("provider"), teardown: receipt("provider"),
    }),
  ]),
  package: exact({
    version, archiveSha256: sha256, cleanInstall: yes, excludesPrivateEvidence: yes,
    runtimeFiles: keyed(runtimeFiles, sha256), sourceFiles: keyed(applicationFiles, sha256),
    proof: receipt("clean-package"),
  }),
  release: exact({
    commit: revision,
    tag: z.string().regex(/^v(?:0|[1-9]\d{0,6})\.(?:0|[1-9]\d{0,6})\.(?:0|[1-9]\d{0,6})$/),
    pullRequest: z.int().min(1).max(9_999_999), pullRequestHead: revision,
    slug: z.string().max(100).regex(/^20\d{2}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/),
    changelogHtmlSha256: sha256,
    chromium: releasedRender("chromium"), webkit: releasedRender("webkit"),
  }),
});

const normalizedReceipt = exact({
  schema: z.literal("harness-observation/v1"),
  mode: z.enum(["live", "synthetic"]),
  case: z.string().max(120).regex(/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/),
  observer: z.enum(observations),
  observedAt: z.iso.datetime(),
  commit: revision,
  source: z.string().regex(/^[a-z][a-z0-9-]{2,40}$/),
  outcome: z.string().regex(/^[a-z][a-z-]{2,40}$/),
  claim: z.record(z.string(), z.json()),
  artifacts: z.array(exact({ file: z.string().max(180).regex(artifactPath), sha256 })).min(1).max(4),
});

function requireProof(condition, message) {
  if (!condition) throw new Error(message);
}

function withoutProofs(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(withoutProofs);
  return Object.fromEntries(Object.entries(value).filter(([, child]) =>
    !child || typeof child !== "object" || !("observer" in child))
    .map(([key, child]) => [key, withoutProofs(child)]));
}

function observation(record, path, owner) {
  const [area, name, part] = path;
  const claim = withoutProofs(owner);
  switch (area) {
    case "mac": return { source: "installed-manifest", outcome: "observed", claim };
    case "messages": {
      const { owner: _owner, mini: _mini, ...exchange } = record.messages[name];
      return { source: part === "owner" ? "sender-visible-messages" : "worker-messages-history",
        outcome: "delivered", claim: { ...claim, ...exchange } };
    }
    case "desktop":
      return { source: part === "effect" ? "visible-desktop-action" : "installed-app-inventory",
        outcome: part === "effect" ? "confirmed" : owner.state === "verified" ? "installed" : "not-installed", claim };
    case "clipboard":
      return { source: "desktop-clipboard-readback", outcome: name === "approved" ? "read" : "prevented", claim };
    case "permissions":
      return { source: part === "effect" ? "desktop-effect-readback" : "permission-receipt",
        outcome: part === "effect" ? owner.effects === 1 ? "confirmed" : "prevented" : owner.decision, claim };
    case "runtimes": return { source: "local-run-receipt", outcome: "completed", claim };
    case "skills":
      return { source: name === "script" ? "installed-script-receipt" : name === "reference" ? "installed-skill-resource" : "installed-skill-catalog",
        outcome: name === "script" && owner.state === "blocked" ? "blocked" : "confirmed", claim };
    case "database": return { source: "sqlite-native-readback", outcome: "confirmed", claim };
    case "workspace": return { source: "workspace-owner-state", outcome: "confirmed", claim };
    case "context": return { source: "worker-context-readback", outcome: "confirmed", claim };
    case "remote":
      return owner.state === "not-configured" ? { source: "installed-provider-readiness", outcome: "not-configured", claim }
        : { source: name === "run" ? "e2b-execution-receipt" : "e2b-teardown-receipt",
          outcome: name === "run" ? "completed" : "terminated", claim };
    case "package": return { source: "clean-package-install", outcome: "confirmed", claim };
    case "release": {
      const { chromium: _chromium, webkit: _webkit, ...identity } = record.release;
      return { source: "public-browser-render", outcome: "rendered", claim: { ...claim, ...identity } };
    }
    default: throw new Error("Observation type is not supported.");
  }
}

function collectReceipts(record) {
  const receipts = [];
  function walk(value, path = [], owner = null) {
    if (!value || typeof value !== "object") return;
    if ("observer" in value) {
      receipts.push({ proof: value, caseId: path.join("."), ...observation(record, path, owner) });
    } else {
      for (const [key, child] of Object.entries(value)) walk(child, [...path, key], value);
    }
  }
  walk(record);
  return receipts;
}

function releaseBlockers(record) {
  return record.skills.script.state === "blocked" ? ["installed-named-script-remote-validation-unavailable"] : [];
}

function verifiedResult(record, receipts, urls) {
  const unavailable = releaseBlockers(record);
  const allCapabilitiesVerified = unavailable.length === 0;
  return {
    verified: allCapabilitiesVerified,
    requiredLocalPublicVerified: true,
    allCapabilitiesVerified,
    verifiedScope: allCapabilitiesVerified ? "installed-local-remote-and-public" : "installed-local-and-public",
    unavailable,
    installedNamedScript: record.skills.script.state === "verified" ? "verified" : "unavailable",
    remote: record.remote.state,
    receipts,
    ...urls,
  };
}

function validateRecord(raw, mode) {
  const result = liveEvidence.safeParse(raw);
  if (!result.success) {
    const fields = result.error.issues.slice(0, 12).map(issue =>
      issue.path.filter(part => typeof part === "number" || /^[A-Za-z][A-Za-z0-9/-]*$/.test(part)).join(".") || "record");
    throw new Error(`Invalid required evidence fields: ${fields.join(", ")}.`);
  }
  const record = result.data;
  requireProof(record.mode === mode, "Synthetic evidence cannot verify a live release.");
  const { mac, messages, permissions, clipboard, package: packed, release, skills: installed, database } = record;
  requireProof(mac.deployedFrom === release.commit, "Installed revision does not match the released commit.");
  requireProof(release.tag === `v${packed.version}`, "Package version does not match the release tag.");
  for (const file of runtimeFiles) {
    const item = mac.common[file];
    requireProof(item.publicSha256 === item.installedSha256 && packed.runtimeFiles[file] === item.publicSha256,
      "Shared runtime files do not match across package and Mac mini.");
  }
  for (const file of applicationFiles) {
    requireProof(mac.overlay[file].publicSha256 === packed.sourceFiles[file],
      "Package source does not match the public side of the private overlay.");
  }
  const markers = new Set();
  for (const entry of Object.values(messages)) {
    const { owner, mini, firstReplyMs, finalReplyMs } = entry;
    requireProof(owner.request === mini.request && owner.reply === mini.reply && owner.request !== owner.reply &&
      firstReplyMs <= finalReplyMs && entry.directChat === messages.ordinary.directChat &&
      !markers.has(owner.request) && !markers.has(owner.reply),
    "The two Messages views do not agree on distinct exchanges or their timing.");
    markers.add(owner.request);
    markers.add(owner.reply);
  }
  requireProof(messages.sameChatApproval.operation === permissions.approved.operation, "Approval does not match the Messages exchange.");
  requireProof(new Set(Object.values(permissions).map(v => v.operation)).size === 4,
    "Permission cases must use distinct operations.");
  requireProof(clipboard.approved.operation !== clipboard.denied.operation &&
    clipboard.approved.fixtureSha256 === clipboard.approved.observedSha256, "Clipboard consent proof does not match.");
  for (const use of [installed.reference, installed.script]) {
    requireProof(installed.installed[use.skill].revision === use.revision, "The loaded skill revision differs from the installed package.");
  }
  requireProof((record.remote.state === "not-configured") === (installed.script.state === "blocked"),
    "Installed script readiness must match the verified provider configuration.");
  requireProof(installed.dataViz.beforeRevision === installed.dataViz.afterRevision, "The existing Data Viz skill changed.");
  requireProof(database.migrations.every((migration, index) => migration.version === index + 1) &&
    new Set(database.migrations.map(migration => migration.sha256)).size === 8 &&
    database.databaseLocation !== database.notesLocation, "Database V2 migration order or store identity does not match.");
  for (const engine of [release.chromium, release.webkit]) {
    requireProof(engine.htmlSha256 === release.changelogHtmlSha256, "Browser render does not match the recorded changelog revision.");
  }
  return record;
}

async function readBounded(path, maximum) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = await handle.stat();
    const { size } = file;
    requireProof(file.isFile() && size > 0 && size <= maximum, "Evidence file type or size is invalid.");
    const bytes = Buffer.alloc(size + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    requireProof(bytesRead === size, "Evidence file changed while it was being verified.");
    return bytes.subarray(0, size);
  } finally {
    await handle.close();
  }
}

async function verifyArtifacts(record, directory) {
  const used = new Set();
  const hashes = new Set();
  const checkedArtifacts = new Map();
  for (const { proof, caseId, source, outcome, claim } of collectReceipts(record)) {
    const pathname = join(directory, proof.file);
    requireProof(!used.has(pathname) && !hashes.has(proof.sha256), "Each observation needs its own evidence receipt.");
    used.add(pathname);
    hashes.add(proof.sha256);
    requireProof(Date.parse(proof.observedAt) <= Date.now() + 5 * 60_000, "Evidence has a future observation time.");
    requireProof(pathname === await realpath(pathname), "Evidence receipts must use direct paths in the evidence directory.");
    const bytes = await readBounded(pathname, manifestLimit);
    requireProof(digest(bytes) === proof.sha256, "An evidence receipt does not match its recorded digest.");
    let parsed;
    try { parsed = normalizedReceipt.safeParse(JSON.parse(bytes.toString("utf8"))); } catch {}
    requireProof(parsed?.success, "An evidence receipt lacks the required normalized observation.");
    const observed = parsed.data;
    requireProof(observed.mode === record.mode && observed.case === caseId && observed.observer === proof.observer &&
      observed.observedAt === proof.observedAt && observed.commit === record.mac.deployedFrom &&
      observed.source === source && observed.outcome === outcome && isDeepStrictEqual(observed.claim, claim),
    `Observation receipt does not corroborate ${caseId}.`);
    for (const artifact of observed.artifacts) {
      const exactPath = join(directory, artifact.file);
      if (!checkedArtifacts.has(exactPath)) {
        requireProof(exactPath === await realpath(exactPath), "Evidence artifacts must use direct paths in the evidence directory.");
        checkedArtifacts.set(exactPath, digest(await readBounded(exactPath, archiveLimit)));
      }
      requireProof(checkedArtifacts.get(exactPath) === artifact.sha256, "An evidence artifact does not match its recorded digest.");
    }
  }
  return used.size;
}

async function getOfficial(fetcher, url, kind) {
  const response = await fetcher(url, {
    method: "GET", redirect: "error", signal: AbortSignal.timeout(12_000),
    headers: {
      "User-Agent": "iphone-agent-release-verifier",
      Accept: kind === "json" ? "application/vnd.github+json" : "text/html",
    },
  });
  requireProof(response.status === 200 && (!response.url || response.url === url), "The official release source was not directly reachable.");
  const type = response.headers.get("content-type") ?? "";
  requireProof(kind === "json" ? /(?:^|[+/])json(?:;|$)/i.test(type) : /^text\/html(?:;|$)/i.test(type),
    "The official release source returned the wrong content type.");
  const chunks = [];
  let size = 0;
  requireProof(response.body, "The official release source returned an empty response.");
  for await (const chunk of response.body) {
    size += chunk.length;
    requireProof(size <= 4 * 1024 * 1024, "The official release response exceeds the verification limit.");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, size);
  return kind === "json" ? JSON.parse(bytes.toString("utf8")) : bytes;
}

async function verifyPublic(record, fetcher) {
  const { tag, commit, pullRequest, pullRequestHead, slug, changelogHtmlSha256 } = record.release;
  const entry = `${site}/changelog/${slug}/`;
  const publicRelease = `${github}/releases/tag/${tag}`;
  const publicPr = `${github}/pull/${pullRequest}`;
  const [published, tagCommit, pr, page] = await Promise.all([
    getOfficial(fetcher, `${api}/releases/tags/${tag}`, "json"),
    getOfficial(fetcher, `${api}/commits/${tag}`, "json"),
    getOfficial(fetcher, `${api}/pulls/${pullRequest}`, "json"),
    getOfficial(fetcher, entry, "html"),
  ]);
  requireProof(published.tag_name === tag && published.html_url === publicRelease &&
    published.draft === false && published.prerelease === false && Number.isFinite(Date.parse(published.published_at)),
  "GitHub did not confirm the recorded public release.");
  requireProof(tagCommit.sha === commit && pr.number === pullRequest && pr.html_url === publicPr &&
    pr.merged === true && pr.state === "closed" && pr.merge_commit_sha === commit &&
    pr.head?.sha === pullRequestHead && pr.base?.ref === "main" &&
    pr.base?.repo?.full_name?.toLowerCase() === repository.toLowerCase(),
  "GitHub tag and merged PR do not match the recorded release commit.");
  const html = page.toString("utf8");
  const canonical = [...html.matchAll(/<link\b[^>]*>/gi)].filter(match => /\brel=["']canonical["']/i.test(match[0]));
  requireProof(digest(page) === changelogHtmlSha256 && canonical.length === 1 &&
    /\bhref=["']([^"']+)["']/i.exec(canonical[0][0])?.[1] === entry &&
    html.includes(record.package.version) && html.includes(publicRelease),
  "The hosted changelog does not match its release and render evidence.");
  return { pullRequest: publicPr, release: publicRelease, changelog: entry };
}

export async function runHarnessSmoke({ mode, path } = {}) {
  if (mode === "contract") {
    return {
      schema: z.toJSONSchema(liveEvidence, { unrepresentable: "any" }),
      receipt: z.toJSONSchema(normalizedReceipt, { unrepresentable: "any" }),
      receiptSources: {
        mac: "installed-manifest / observed",
        "messages.<case>.owner.proof": "sender-visible-messages / delivered",
        "messages.<case>.mini.proof": "worker-messages-history / delivered",
        "desktop.<browser>.inventory": "installed-app-inventory / installed or not-installed",
        "desktop.<browser>.effect": "visible-desktop-action / confirmed",
        clipboard: "desktop-clipboard-readback / read or prevented",
        "permissions.<case>.approval": "permission-receipt / decision",
        "permissions.<case>.effect": "desktop-effect-readback / confirmed or prevented",
        runtimes: "local-run-receipt / completed",
        "skills.installed and skills.dataViz": "installed-skill-catalog / confirmed",
        "skills.reference": "installed-skill-resource / confirmed",
        "skills.script": "installed-script-receipt / confirmed or blocked",
        database: "sqlite-native-readback / confirmed",
        workspace: "workspace-owner-state / confirmed",
        context: "worker-context-readback / confirmed",
        "remote.proof": "installed-provider-readiness / not-configured",
        "remote.run": "e2b-execution-receipt / completed",
        "remote.teardown": "e2b-teardown-receipt / terminated",
        package: "clean-package-install / confirmed",
        release: "public-browser-render / rendered",
      },
      notes: [
        "Use mode live in the record and receipts; synthetic receipts cannot qualify a live result.",
        "Keep unique normalized JSON receipt files under receipts beside the record, and linked redacted logs, captures or collector results under artifacts.",
        "A receipt case is the full dot path of the proof field, for example messages.ordinary.owner.proof. Record its observer, UTC observedAt, commit, derived source, outcome, claim, and referenced artifact hashes.",
        "A claim has exactly the fields of the proof's containing record object apart from all receipt fields. For Messages additionally include the enclosing exchange fields apart from owner and mini. For release renders additionally include the enclosing release fields apart from chromium and webkit.",
        "Derive each receipt from its independent source and support it with a redacted artifact. A hash establishes file consistency, not the authenticity or meaning of raw observations.",
        "Record shared runtime and private overlay SHA-256 digests. Shared runtime hashes must match the clean package.",
        "package.sourceFiles carries public release source hashes, including the lockfile that npm omits from the packed install.",
        "Hash the same direct chat identifier and exchanged markers on each Mac without exposing the chat or device identities.",
        "Use not-installed only for a browser whose inventory was observed. A configured remote runner must have both run and teardown evidence.",
        "If optional E2B is positively unconfigured, record the installed named script as blocked with its actual receipt. Passing required local/public checks then exits successfully with requiredLocalPublicVerified:true, allCapabilitiesVerified:false, and an explicit unavailable script.",
        "Hash the decoded final changelog HTML response. Browser observations must refer to that revision.",
      ],
    };
  }
  if (mode === "self-test") return selfTest();
  requireProof(mode === "verify-evidence" && typeof path === "string" && path, "Select --self-test, --contract, or --verify-evidence <file>.");
  const pathname = await realpath(resolve(path));
  const record = validateRecord(JSON.parse((await readBounded(pathname, manifestLimit)).toString("utf8")), "live");
  const receipts = await verifyArtifacts(record, dirname(pathname));
  return verifiedResult(record, receipts, await verifyPublic(record, fetch));
}

async function selfTest() {
  const root = await mkdtemp(join(await realpath(tmpdir()), "iphone-harness-verifier-"));
  try {
    await mkdir(join(root, "receipts"), { mode: 0o700 });
    await mkdir(join(root, "artifacts"), { mode: 0o700 });
    let sequence = 0;
    const proof = observer => {
      const mark = `synthetic-${++sequence}`;
      return { observer, file: `receipts/${mark}.json`, sha256: digest(mark), observedAt: "2026-12-01T00:00:00Z" };
    };
    const exchange = mark => {
      const identifiers = { request: digest(`request-${mark}`), reply: digest(`reply-${mark}`) };
      return { directChat: digest("direct-chat"), owner: { ...identifiers, proof: proof("owner-messages") },
        mini: { ...identifiers, proof: proof("mac-mini-messages") }, firstReplyMs: 200, finalReplyMs: 300 };
    };
    const files = names => Object.fromEntries(names.map(name => [name, { publicSha256: digest(name), installedSha256: digest(name) }]));
    const operation = (decision, effects) => ({ decision, effects, operation: digest(decision),
      approval: proof("mac-mini-messages"), effect: proof("mac-mini-desktop") });
    const browser = () => ({ state: "verified", session: digest("observed-session"), opened: true, visibleResult: true,
      inventory: proof("mac-mini-desktop"), effect: proof("mac-mini-desktop") });
    const skill = Object.fromEntries(skills.map(name => [name, { revision: digest(name), proof: proof("mac-mini-runtime") }]));
    const slug = "2026-12-08-synthetic-check";
    const entry = `${site}/changelog/${slug}/`;
    const publicRelease = `${github}/releases/tag/v0.0.1`;
    const html = `<!doctype html><link rel="canonical" href="${entry}"><h1>0.0.1</h1><a href="${publicRelease}">Release</a>`;
    const htmlSha256 = digest(html);
    const commit = "1".repeat(40);
    const head = "2".repeat(40);
    const record = {
      schema: "harness-live-release/v1", mode: "synthetic",
      mac: { deployedFrom: commit, workerRunning: true, watcherRunning: true, helperSha256: digest("helper"),
        manifest: proof("mac-mini-runtime"), common: files(runtimeFiles), overlay: files(applicationFiles) },
      messages: { ordinary: exchange("ordinary"), sameChatApproval: { ...exchange("approval"), operation: digest("approved") },
        parallelWhileHeld: { ...exchange("parallel"), unrelatedReplyBeforeApprovalRelease: true } },
      desktop: { safari: browser(), chrome: browser(), opera: { state: "not-installed", inventory: proof("mac-mini-desktop") },
        operaGx: { state: "not-installed", inventory: proof("mac-mini-desktop") } },
      clipboard: { approved: { operation: digest("clip-allowed"), fixtureSha256: digest("clip"), observedSha256: digest("clip"),
        proof: proof("mac-mini-desktop") }, denied: { operation: digest("clip-denied"), reads: 0, proof: proof("mac-mini-desktop") } },
      permissions: Object.fromEntries(["approved", "declined", "revoked", "locked"].map((state, index) => [state, operation(state, index === 0 ? 1 : 0)])),
      runtimes: Object.fromEntries(["javascript", "typescript", "python"].map(name => [name,
        { backend: "local", outputMatched: true, proof: proof("mac-mini-runtime") }])),
      skills: { installed: skill, dataViz: { count: 1, beforeRevision: digest("data-viz"), afterRevision: digest("data-viz"), proof: proof("mac-mini-runtime") },
        reference: { skill: "thorbit", revision: skill.thorbit.revision, readBack: true, proof: proof("mac-mini-runtime") },
        script: { state: "blocked", skill: "thorbit", revision: skill.thorbit.revision, executed: false,
          reason: "remote-validation-unavailable", proof: proof("mac-mini-runtime") } },
      database: { applicationId: 1129338418,
        migrations: Array.from({ length: 8 }, (_, i) => ({ version: i + 1, sha256: digest(`sql-${i}`) })),
        integrity: "ok", reopened: true, databaseLocation: digest("database"), notesLocation: digest("notes"), proof: proof("mac-mini-runtime") },
      workspace: { item: digest("item"), applied: 1, duplicateChecked: true, restartChecked: true, ownerStateMatched: true, proof: proof("mac-mini-runtime") },
      context: { ordinaryHarnessTools: 0, clipboardWithoutConsent: 0, intermediateOutputExcluded: true, finalOutputBounded: true, proof: proof("mac-mini-runtime") },
      remote: { state: "not-configured", reason: "no-provider-binding", proof: proof("mac-mini-runtime") },
      package: { version: "0.0.1", archiveSha256: digest("archive"), cleanInstall: true, excludesPrivateEvidence: true,
        runtimeFiles: Object.fromEntries(runtimeFiles.map(name => [name, digest(name)])),
        sourceFiles: Object.fromEntries(applicationFiles.map(name => [name, digest(name)])),
        proof: proof("clean-package") },
      release: { commit, tag: "v0.0.1", pullRequest: 1, pullRequestHead: head, slug, changelogHtmlSha256: htmlSha256,
        chromium: { rendered: true, htmlSha256, proof: proof("chromium") }, webkit: { rendered: true, htmlSha256, proof: proof("webkit") } },
    };
    async function writeObservations(fixture) {
      const saved = new Map();
      for (const { proof: item, caseId, source, outcome, claim } of collectReceipts(fixture)) {
        const artifact = item.file.replace(/^receipts/, "artifacts").replace(/\.json$/, ".log");
        const trace = `Synthetic collector evidence for ${caseId} from ${source}.\n`;
        const envelope = {
          schema: "harness-observation/v1", mode: "synthetic", case: caseId, observer: item.observer,
          observedAt: item.observedAt, commit, source, outcome, claim, artifacts: [{ file: artifact, sha256: digest(trace) }],
        };
        const bytes = JSON.stringify(envelope);
        item.sha256 = digest(bytes);
        await writeFile(join(root, artifact), trace, { mode: 0o600 });
        await writeFile(join(root, item.file), bytes, { mode: 0o600 });
        saved.set(caseId, { item, envelope });
      }
      return saved;
    }
    const saved = await writeObservations(record);
    const offlineReceipts = sequence;
    assert.equal(await verifyArtifacts(validateRecord(record, "synthetic"), root), offlineReceipts);
    assert.deepEqual(releaseBlockers(record), ["installed-named-script-remote-validation-unavailable"]);
    assert.deepEqual(verifiedResult(record, offlineReceipts, {}), {
      verified: false, requiredLocalPublicVerified: true, allCapabilitiesVerified: false,
      verifiedScope: "installed-local-and-public", unavailable: ["installed-named-script-remote-validation-unavailable"],
      installedNamedScript: "unavailable", remote: "not-configured", receipts: offlineReceipts,
    });
    const bad = [
      copy => delete copy.clipboard,
      copy => delete copy.mac.common[runtimeFiles[0]],
      copy => { copy.mac.common[runtimeFiles[0]].installedSha256 = digest("wrong"); },
      copy => { copy.package.sourceFiles[applicationFiles[0]] = digest("wrong"); },
      copy => { copy.messages.ordinary.mini.reply = digest("wrong"); },
      copy => { copy.messages.ordinary.directChat = digest("unrelated-chat"); },
      copy => { copy.messages.sameChatApproval.operation = digest("wrong"); },
      copy => { copy.desktop.safari.state = "not-installed"; },
      copy => { copy.permissions.revoked.effects = 1; },
      copy => { copy.clipboard.denied.reads = 1; },
      copy => { copy.skills.dataViz.count = 2; },
      copy => { copy.database.migrations.reverse(); },
      copy => { copy.workspace.applied = 2; },
      copy => { copy.remote = { state: "verified", backend: "e2b", terminated: false }; },
      copy => { copy.skills.script = { state: "verified", skill: "thorbit", revision: skill.thorbit.revision,
        executed: true, resultMatched: true, proof: proof("mac-mini-runtime") }; },
      copy => { copy.release.commit = "4".repeat(40); },
      copy => { copy.release.chromium.htmlSha256 = digest("wrong"); },
      copy => { copy.mac.manifest.file = "../outside.log"; },
    ];
    for (const change of bad) {
      const changed = structuredClone(record);
      change(changed);
      assert.throws(() => validateRecord(changed, "synthetic"));
    }
    assert.throws(() => validateRecord(record, "live"));
    const duplicate = structuredClone(record);
    duplicate.database.proof = duplicate.mac.manifest;
    await assert.rejects(verifyArtifacts(duplicate, root), /own evidence receipt/);
    const mismatched = structuredClone(record);
    mismatched.mac.helperSha256 = digest("different helper");
    await assert.rejects(verifyArtifacts(validateRecord(mismatched, "synthetic"), root), /Observation receipt does not corroborate mac\.manifest/);
    const mismatchedObservations = [
      ["messages.ordinary.owner.proof", observation => { observation.claim.request = digest("unrelated-exchange"); }],
      ["messages.ordinary.mini.proof", observation => { observation.outcome = "attempted"; }],
      ["messages.sameChatApproval.owner.proof", observation => { observation.case = "messages.ordinary.owner.proof"; }],
      ["messages.parallelWhileHeld.mini.proof", observation => { observation.observer = "owner-messages"; }],
      ["desktop.safari.inventory", observation => { observation.source = "visible-desktop-action"; }],
      ["desktop.chrome.effect", observation => { observation.outcome = "failed"; }],
      ["permissions.revoked.effect", observation => { delete observation.claim.effects; }],
      ["skills.script.proof", observation => { observation.claim.executed = true; }],
      ["release.webkit.proof", observation => { observation.claim.htmlSha256 = digest("different-html"); }],
      ["package.proof", observation => { observation.claim.archiveSha256 = digest("different-archive"); }],
      ["remote.proof", observation => { delete observation.artifacts; }],
      ["database.proof", observation => { observation.mode = "live"; }],
    ];
    for (const [caseId, change] of mismatchedObservations) {
      const { item, envelope } = saved.get(caseId);
      const swapped = structuredClone(envelope);
      change(swapped);
      const bytes = JSON.stringify(swapped);
      item.sha256 = digest(bytes);
      await writeFile(join(root, item.file), bytes);
      await assert.rejects(verifyArtifacts(validateRecord(record, "synthetic"), root), /Observation receipt|normalized observation/);
      const original = JSON.stringify(envelope);
      item.sha256 = digest(original);
      await writeFile(join(root, item.file), original);
    }
    const manifestArtifact = saved.get("mac.manifest").envelope.artifacts[0];
    const originalArtifact = await readBounded(join(root, manifestArtifact.file), archiveLimit);
    await writeFile(join(root, manifestArtifact.file), "changed artifact");
    await assert.rejects(verifyArtifacts(record, root), /artifact does not match/);
    await writeFile(join(root, manifestArtifact.file), originalArtifact);
    const installedProof = structuredClone(record);
    installedProof.remote = { state: "verified", backend: "e2b", syntheticInputOnly: true, outputMatched: true,
      desktopUnavailable: true, terminated: true, sandbox: digest("synthetic-sandbox"), run: proof("provider"), teardown: proof("provider") };
    assert.throws(() => validateRecord(installedProof, "synthetic"), /script readiness/);
    installedProof.skills.script = { state: "verified", skill: "thorbit", revision: skill.thorbit.revision,
      executed: true, resultMatched: true, proof: proof("mac-mini-runtime") };
    await writeObservations(installedProof);
    assert.equal(await verifyArtifacts(validateRecord(installedProof, "synthetic"), root), offlineReceipts + 1);
    assert.deepEqual(releaseBlockers(installedProof), []);
    assert.equal(verifiedResult(installedProof, offlineReceipts + 1, {}).allCapabilitiesVerified, true);
    await writeObservations(record);
    await writeFile(join(root, record.mac.manifest.file), "changed");
    await assert.rejects(verifyArtifacts(record, root), /digest/);
    const replies = new Map([
      [`${api}/releases/tags/v0.0.1`, { tag_name: "v0.0.1", html_url: publicRelease, draft: false, prerelease: false, published_at: "2026-12-01T00:00:00Z" }],
      [`${api}/commits/v0.0.1`, { sha: commit }],
      [`${api}/pulls/1`, { number: 1, state: "closed", merged: true, html_url: `${github}/pull/1`, merge_commit_sha: commit,
        head: { sha: head }, base: { ref: "main", repo: { full_name: repository } } }],
      [entry, html],
    ]);
    const mockedRead = async (url, request) => {
      assert.equal(request.method, "GET");
      assert.equal(request.redirect, "error");
      assert.ok(replies.has(url));
      return typeof replies.get(url) === "string"
        ? new Response(replies.get(url), { headers: { "content-type": "text/html" } })
        : Response.json(replies.get(url));
    };
    assert.equal((await verifyPublic(record, mockedRead)).release, publicRelease);
    replies.get(`${api}/commits/v0.0.1`).sha = "3".repeat(40);
    await assert.rejects(verifyPublic(record, mockedRead), /do not match/);
    return { offline: true, receipts: offlineReceipts, rejectedCases: bad.length + mismatchedObservations.length + 7 };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function main([command, ...args]) {
  const mode = command?.startsWith("--") ? command.slice(2) : "";
  if (args.length !== (mode === "verify-evidence" ? 1 : 0)) throw new Error("Select --self-test, --contract, or --verify-evidence <file>.");
  const result = await runHarnessSmoke({ mode, path: args[0] });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (mode === "verify-evidence" && !result.requiredLocalPublicVerified) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).catch(error => {
    const message = error instanceof Error ? error.message : "";
    const publicMessage = /^(?:Invalid required evidence fields:|Synthetic evidence|Installed revision|Installed script|Package version|Package source|Shared runtime|The two Messages|Approval does|Permission cases|Clipboard consent|The loaded skill|The existing Data Viz|Database V2|Browser render|Evidence |Each observation|An evidence receipt|An evidence artifact|Observation receipt|The official release|GitHub |The hosted changelog|Select )/.test(message);
    process.stderr.write(`${publicMessage ? message : "Release evidence could not be verified."}\n`);
    process.exitCode = 1;
  });
}
