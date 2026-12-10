import { createShareManagement } from "./files/manage-share.mjs";
import { createShareApproval } from "./files/share-approval.mjs";
import { shareOrigin } from "./files/share-input.mjs";
import { createForgetService } from "./privacy/create-forget-service.mjs";
import { createPacketCleanupFence, packetCleanupPath } from "./packets/packet-cleanup-fence.mjs";
import { createPilotMail, pilotMailConfig } from "./adapters/pilot-mail.mjs";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { createAutonomy, seedUser } from "./autonomy/create-autonomy.mjs";
import { createCloud } from "./cloud/create-cloud.mjs";
import { createSites } from "./cloud/sites.mjs";
import { createImageTools } from "./adapters/fal-images.mjs";
import { createFileTools } from "./adapters/local-files.mjs";
import { createCredentials } from "./adapters/credentials.mjs";
import { configuredCredentialNames, credentialRuntimeEnv, ownerCredentialPath, readOwnerCredentials } from "./adapters/owner-credential-env.mjs";
import { createCredentialIntake, credentialEntry } from "./imessage/credential-intake.mjs";
import { createCodingAgents } from "./adapters/coding-agents.mjs";
import { createTailscale } from "./adapters/tailscale.mjs";
import { defaultPrograms, programName } from "./cloud/site-command-rules.mjs";
import { ownerNamer } from "./assistant/owner-name.mjs";
import * as prompts from "./packets/plain-prompt.mjs";
import { hideSkills, loadSkill, skillCatalog, skillPackage, skillTools, useOwnerName, useSkillHome } from "./skill-system/skills.mjs";
import { createServers, serverTools, withServers } from "./adapters/mcp-servers.mjs";
import { thorbitPresets } from "./adapters/thorbit-servers.mjs";
import { createJudge } from "./permission/create-judge.mjs";
import { ownerApprovalMode } from "./permission/owner-approval.mjs";
import { createPermissionRouter, localPermissionCheck, localStandingPermissionCheck } from "./permission/permission-router.mjs";
import { createGmailFilingApproval } from "./permission/gmail-filing-approval.mjs";
import { createChoiceJudge } from "./permission/create-choice-judge.mjs";
import { createLedger, during } from "./ledger/create-ledger.mjs";
import { createTranscript } from "./history/create-transcript.mjs";
import { writeCheckpoint } from "./history/checkpoint-authoring.mjs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { summarizeCheckpoint } from "./history/compaction.mjs";
import { createToolbox } from "./assistant/create-toolbox.mjs";
import { constants, realpathSync } from "node:fs";
import { access, lstat, mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { z } from "zod";
import { createAssistant } from "./assistant/create-assistant.mjs";
import { createMessagesIntake } from "./imessage/create-messages-intake.mjs";
import { configuredImsg } from "./imessage/imsg-binary.mjs";
import { createWorker } from "./imessage/worker.mjs";
import { connectScraper, connectionIsReady } from "./adapters/mcp-client.mjs";
import { gmailConnectionInventory, startGmailConnection } from "./adapters/gmail-onboarding.mjs";
import { ensureOwnerContext, loadOwnerContext, openOwnerContext, memoryStore, ownerContextPath, WorkerStateError, isWorkerStateUnavailable } from "./adapters/memory-store.mjs";
import { createNullMcpClient } from "./adapters/create-null-mcp-client.mjs";
import { calendarRows, decodeCalendarRead, taskListPath } from "./autonomy/on-time.mjs";
import { filterAvailablePlaybooks } from "./packets/filter-available-playbooks.mjs";
import { packetNames } from "./packets/packet-registry.mjs";
import { chooseMemoryBackend } from "./memory/choose-memory-backend.mjs";
import { createDurableMemory } from "./durable-memory/create-durable-memory.mjs";
import { listKnownMemoryPaths } from "./memory/list-known-memory-paths.mjs";
import { memoryBackend } from "./memory/memory-port.mjs";
import { hasSavedNotes, restoreFailedMessage } from "./memory/saved-notes.mjs";
import { readMemorySetting } from "./memory/read-memory-setting.mjs";
import { createAccountUsageReader } from "./providers/create-account-usage-reader.mjs";
import { createProviderModels, readCompactionLimit, readModelConfiguration } from "./providers/configure-provider-models.mjs";
import { readProviderUsage } from "./providers/read-provider-usage.mjs";
import { modelPattern } from "./models/model-choice.mjs";
import { seedSchedules, startLocalTimer } from "./autonomy/schedules.mjs";
import { macMessages, ownerRoute } from "./imessage/mac-messages.mjs";
import { createTranscriber, createVoiceMessages, voiceModel } from "./imessage/voice-messages.mjs";
import { createMedia } from "./imessage/media-messages.mjs";
import { createPresence, presenceLevel } from "./imessage/show-presence.mjs";
import { canUseConsole } from "./imessage/desktop-session.mjs";
import { createContextInspection } from "./diagnostics/context-inspection.mjs";
import { createFailureJournal } from "./diagnostics/failure-journal.mjs";
import { createNightlyDiagnostics } from "./diagnostics/nightly-report.mjs";
import { createHarnessAmbientContext } from "./harness/ambient-context.mjs";
import { createConnectedRecall } from "./assistant/create-connected-recall.mjs";
import { createConnectedHarnessOperations, createHarnessBroker, HarnessOperationBlocked } from "./harness/broker.mjs";
import { createComputerUse } from "./harness/computer-use.mjs";
import { createLifeWorkspace } from "./harness/life-workspace.mjs";
import { createLocalRuntime } from "./harness/local-runtime.mjs";
import { createHarnessContinuation } from "./harness/messages-continuation.mjs";
import { createRemoteRuntime } from "./harness/remote-runtime.mjs";
import { artifactRefSchema, digestSchema, languageSchema, maximumOperations, maximumSourceBytes,
  normalizeSkillScriptCode, operationNameSchema, runCodeSchema, runIdSchema, runResultSchema, skillScriptName, sourceSchema } from "./harness/run-contract.mjs";
import { createHarnessRunStore } from "./harness/run-store.mjs";
import { createGitHubSkillArchive, createSkillInstaller, createSkillSyntaxValidator } from "./harness/skill-install.mjs";
import { createGitOperations, createHttpOperations, createWorkspaceOperations } from "./harness/workspace-operations.mjs";
import { credentialFree } from "./packets/check-packet-usable.mjs";
import { createDatabaseV2ProjectRead, thorbitPackagePlan } from "./harness/thorbit-packages.mjs";

import { imessagePhonePattern } from "./imessage/routing.mjs";

let withoutSavedValues = line => line;
const log = (line, callback) => process.stderr.write(`${new Date().toISOString()} ${withoutSavedValues(line)}\n`, callback);
const timerFailureMessages = {
  state: "check deferred because worker state was unavailable.",
  check: "check failed.",
  contract: "check returned an invalid next check time.",
};
function logTimerFailure({ timerId, stage }) {
  const label = timerId === "autonomy" ? "Autonomy" : "Scheduled task";
  log(`${label} ${timerFailureMessages[stage]}`);
}

class SetupError extends Error {}
const readinessArguments = z.strictObject({});

const execBounded = promisify(execFile);
const sha256 = input => createHash("sha256").update(input).digest("hex");
const packageName = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/u);
const repositoryName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/u);
const requestedScript = runCodeSchema.shape.code.options[1];
const skillScope = z.array(operationNameSchema).max(24);
const stagePath = z.string().min(5).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*\.zip$/u);
const stageFolders = z.string().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9_./-]*$/u);
const skillSource = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("zip"), file: stagePath, sha256: digestSchema, subfolder: stageFolders.optional() }),
  z.strictObject({ kind: z.literal("github"), repository: repositoryName,
    commit: z.string().regex(/^[a-f0-9]{40}$/u), subfolder: stageFolders.optional() }),
]);
const folderReplacement = z.strictObject({ revision: digestSchema, bundled: z.boolean().optional() });
const hostRemoteName = z.enum(["remote.create", "remote.upload", "remote.reply"]);
const remoteDestination = z.strictObject({
  provider: z.literal("e2b"), apiUrl: z.literal("https://api.e2b.app"), templateId: z.string().max(128),
  buildId: z.uuid(), sandboxId: z.string().max(128).optional(), path: z.string().max(180).optional(),
  sequence: z.int().positive().max(maximumOperations).optional(),
});
const remoteGateSchema = z.strictObject({
  destination: remoteDestination, digest: digestSchema.optional(), bytes: z.int().nonnegative().max(65 * 1024 * 1024).optional(),
});

function harnessConfiguration(env, dataDir) {
  if (env.EA_CODE_HARNESS !== "1") return undefined;
  const path = (name, fallback) => {
    const value = env[name]?.trim() || fallback;
    if (value && !isAbsolute(value)) throw new SetupError(name + " requires an absolute owner-local path.");
    return value;
  };
  const repository = env.EA_CODE_REPO_ID?.trim() || "local/selected";
  if (!repositoryName.safeParse(repository).success) throw new SetupError("EA_CODE_REPO_ID requires an owner/repository name.");
  const preferredBackend = env.EA_CODE_BACKEND?.trim() || "local";
  if (!["local", "remote"].includes(preferredBackend)) throw new SetupError("EA_CODE_BACKEND must be local or remote.");
  return {
    dataDir, repository, preferredBackend,
    lifeRoot: path("EA_LIFE_ROOT", join(homedir(), "life")),
    checkout: path("EA_CODE_REPO"),
    helper: path("EA_CODE_HELPER"),
    gh: path("EA_CODE_GH"),
    packageManifest: path("EA_CODE_PACKAGE_MANIFEST"),
    packagePython: path("EA_CODE_PYTHON", "/usr/bin/python3"),
    remote: { apiKey: env.E2B_API_KEY?.trim(), templateId: env.EA_E2B_TEMPLATE_ID?.trim(),
      buildId: env.EA_E2B_BUILD_ID?.trim() },
  };
}

async function boundedLocalFile(path, maximum) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > maximum) throw new HarnessOperationBlocked();
    const result = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(result, 0, result.length, 0);
    if (bytesRead !== stat.size) throw new HarnessOperationBlocked();
    return result.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function helperExecutable(info) {
  return info?.isFile() && info.nlink === 1 && (info.uid === process.getuid?.() || info.uid === 0) &&
    !(info.mode & 0o022) && Boolean(info.mode & 0o111);
}

async function swiftBridgingOverlay(path, env) {
  const tools = "/Library/Developer/CommandLineTools";
  const { stdout } = await execBounded("/usr/bin/xcode-select", ["-p"], { env, timeout: 5000 }).catch(() => ({}));
  if (stdout?.trim() !== tools) return [];

  const legacy = join(tools, "usr/include/swift/module.modulemap");
  const current = join(tools, "usr/include/swift/bridging.modulemap");
  const hashes = await Promise.all([legacy, current].map(async file => {
    const contents = await readFile(file).catch(() => null);
    return contents && sha256(contents);
  }));
  // This Apple tools installation ships the same SwiftBridging declaration twice.
  // Only shadow the verified legacy copy, in the compiler invocation itself.
  if (hashes[0] !== "d9da6cd205c11e66fa84a857a31b8061ab6fab31a82b805e04e1898725896699" ||
      hashes[1] !== "62a792dbef5ff93f05740f69dde4a8141789ea571c1952baae935af45ffbd520") return [];

  await writeFile(path + ".empty", "", { flag: "wx", mode: 0o600 });
  await writeFile(path, JSON.stringify({
    version: 0, roots: [{ type: "file", name: legacy, "external-contents": path + ".empty" }],
  }), { flag: "wx", mode: 0o600 });
  return ["-Xfrontend", "-vfsoverlay", "-Xfrontend", path, "-Xcc", "-ivfsoverlay", "-Xcc", path];
}

async function prepareDesktopHelper({ helper, dataDir }) {
  return prepareShippedSwiftHelper({ helper, dataDir, stem: "harness-desktop-helper",
    source: new URL("./harness/macos-computer-use.swift", import.meta.url), options: ["-parse-as-library"] });
}

async function prepareShippedSwiftHelper({ helper, dataDir, stem, source, options }) {
  if (process.platform !== "darwin") throw new HarnessOperationBlocked("desktop_helper_requires_macos");
  if (helper) {
    if (!helperExecutable(await lstat(helper).catch(() => null))) throw new HarnessOperationBlocked("desktop_helper_unavailable");
    return helper;
  }

  // Build only the shipped Swift source and publish the result atomically.
  const hash = sha256(await readFile(source));
  const ready = join(dataDir, stem + "-" + hash.slice(0, 24));
  if (helperExecutable(await lstat(ready).catch(() => null))) return ready;
  const temporary = ready + "-" + randomUUID();
  const overlay = temporary + ".json";
  const env = { HOME: homedir(), PATH: "/usr/bin:/bin" };
  try {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const compilerOptions = await swiftBridgingOverlay(overlay, env);
    await execBounded("/usr/bin/xcrun", ["swiftc", "-O", ...options, ...compilerOptions, fileURLToPath(source), "-o", temporary], {
      cwd: dataDir, env, timeout: 90_000, maxBuffer: 64_000,
    });
    if (!helperExecutable(await lstat(temporary))) throw new HarnessOperationBlocked("desktop_helper_build_failed");
    await rename(temporary, ready);
    return ready;
  } catch (error) {
    throw new HarnessOperationBlocked("desktop_helper_build_failed", { cause: error });
  } finally {
    await Promise.all([temporary, overlay, overlay + ".empty"].map(file => unlink(file).catch(() => {})));
  }
}

export async function verifyMessageEffectSetup(env) {
  const helper = env.EA_MESSAGE_EFFECT_HELPER?.trim();
  if (env.EA_MESSAGE_EFFECTS !== "1" && !helper) return;
  if (helper && !isAbsolute(helper)) throw new SetupError("EA_MESSAGE_EFFECT_HELPER requires an absolute path.");
  const dataDir = env.EA_DATA_DIR || join(homedir(), "Library/Application Support/Executive Text Data");
  const binary = await prepareShippedSwiftHelper({ helper, dataDir, stem: "message-effect-helper",
    source: new URL("./imessage/macos-message-effect.swift", import.meta.url), options: [] });
  // An empty request must be rejected before Messages or its composer is opened.
  await new Promise((resolve, reject) => {
    const child = execFile(binary, ["--worker"], { env: {}, timeout: 5_000, maxBuffer: 512 }, (error, stdout) => {
      if (error?.code === 2 && stdout.trim() === "blocked_before_send invalid_request") resolve();
      else reject(new Error("Unexpected native Messages helper response."));
    });
    child.stdin.on("error", () => {});
    child.stdin.end();
  });
  return binary;
}

export async function verifyDesktopSetup(env) {
  const dataDir = env.EA_DATA_DIR || join(homedir(), "Library/Application Support/Executive Text Data");
  const config = harnessConfiguration({ ...env, EA_CODE_HARNESS: "1" }, dataDir);
  const helper = await prepareDesktopHelper(config);
  // Empty input proves the helper starts and speaks the protocol without touching the desktop.
  await new Promise((resolve, reject) => {
    const child = execFile(helper, [], { env: {}, timeout: 5_000, maxBuffer: 4096 }, (error, stdout) => {
      if (error) return reject(error);
      try {
        const result = JSON.parse(stdout);
        if (result.status !== "blocked" || result.reason !== "invalid_desktop_request") {
          throw new Error("Unexpected desktop helper response");
        }
        resolve();
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end();
  });
}

function desktopOperations({ helper, dataDir, writeArtifact }) {
  const configured = createComputerUse({ helperPath: helper, writeArtifact });
  let compiled;
  // Keep one instance so window and observation handles survive later frames.
  const native = () => helper ? configured : (compiled ??= prepareDesktopHelper({ dataDir })
    .then(helperPath => createComputerUse({ helperPath, writeArtifact })).catch(error => {
      compiled = undefined;
      throw error;
    }));
  const nativeOperation = async name => (await native()).operations.find(item => item.name === name);
  return configured.operations.map(descriptor => ({
    ...descriptor,
    async prepare(args, context) {
      if (context.signal?.aborted || !await canUseConsole()) throw new HarnessOperationBlocked("owner_console_unavailable");
      if (helper) await prepareDesktopHelper({ helper, dataDir });
      return (await nativeOperation(descriptor.name)).prepare(args, context);
    },
    async run(args, context) {
      return (await nativeOperation(descriptor.name)).run(args, context);
    },
  }));
}

function createHarnessCalendarReader(mcp) {
  return async ({ from, to, signal }) => {
    if (mcp.connected === false || typeof mcp.connectionInventory !== "function" || !mcp.has?.("read_service_connection")) {
      return { events: [], partial: true };
    }
    const inventory = await mcp.connectionInventory();
    if (signal?.aborted) return { events: [], partial: true };
    const calendars = inventory.connections.filter(item => (item.provider ?? item.providerConfigKey) === "google-calendar");
    const ready = [...new Map(calendars.filter(connectionIsReady).map(item => [item.connectionId, item])).values()];
    const reads = await Promise.all(ready.slice(0, 8).map(async item => {
      const call = { connectionId: item.connectionId, tool: "list-events",
        args: { calendarId: "primary", timeMin: from, timeMax: to, maxResults: 100, singleEvents: true } };
      const raw = await mcp.call("read_service_connection", call, 8_000, signal).catch(() => null);
      const parsed = decodeCalendarRead(raw, item.connectionId, Infinity);
      return {
        complete: parsed.coverage === "complete",
        events: parsed.coverage === "unavailable" ? [] : calendarRows(raw, { connectionId: item.connectionId,
          label: item.providerAccountEmail ?? item.label }),
      };
    }));
    const rows = reads.flatMap(read => read.events);
    return { events: rows.slice(0, 120), partial: !ready.length || ready.length !== calendars.length ||
      inventory.omittedConnections > 0 || ready.length > 8 || reads.some(read => !read.complete) || rows.length > 120 };
  };
}

function selectedConnectedReads(mcp, readCalendar) {
  const connected = createConnectedRecall({ mcp, readAccounts: typeof mcp.connectionInventory === "function"
    ? () => mcp.connectionInventory() : undefined });
  const query = z.strictObject({ query: z.string().trim().min(2).max(200) });
  return [
    ...(mcp.has?.("gmail_search_messages") ? [{ name: "gmail_search", description: "Read bounded results from connected Gmail accounts.",
      schema: query, run: ({ query }) => connected.communications(query, { providers: ["gmail"] }) }] : []),
    ...(mcp.has?.("slack_search_messages") ? [{ name: "slack_search", description: "Read bounded results from connected Slack accounts.",
      schema: query, run: ({ query }) => connected.communications(query, { providers: ["slack"] }) }] : []),
    ...(mcp.has?.("crm_person_search") ? [{ name: "crm_search", description: "Read bounded people and organization results from the connected CRM.",
      schema: query, run: ({ query }) => connected.crm(query) }] : []),
    ...(mcp.has?.("read_service_connection") ? [{ name: "calendar_events", description: "Read current events from the connected calendar over an exact date range.",
      schema: z.strictObject({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) })
        .refine(({ from, to }) => Date.parse(to) > Date.parse(from) && Date.parse(to) - Date.parse(from) <= 7 * 86_400_000),
      run: (args, context) => readCalendar({ ...args, signal: context.signal }) }] : []),
  ];
}

async function readPinnedScript(code) {
  const selected = await skillPackage(code.skill);
  if (selected?.revision !== code.revision) throw new HarnessOperationBlocked("skill_revision_unavailable");
  const folder = join(selected.directory, "scripts");
  const script = join(folder, code.script);
  if (!((await lstat(folder)).isDirectory()) || realpathSync(folder) !== folder || realpathSync(script) !== script) {
    throw new HarnessOperationBlocked("skill_script_unavailable");
  }
  const source = sourceSchema.parse(new TextDecoder("utf-8", { fatal: true }).decode(await boundedLocalFile(script, maximumSourceBytes)));
  let declared = [];
  try {
    const config = await boundedLocalFile(join(selected.directory, "skill-harness.json"), 65_536);
    declared = skillScope.parse(JSON.parse(config.toString("utf8")).scripts?.[code.script]?.capabilities ?? []);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return { source, declared };
}

function safeRunError(error) {
  const code = error?.code ?? error?.reason;
  if (error instanceof HarnessOperationBlocked) {
    if (error.message === "invalid_run_result") return "The script returned an invalid finish summary. Return only the requested evidence in a short nonempty summary and keep the full catalog in the guest.";
    if (error.message === "skill_revision_unavailable") return "The installed skill revision changed. Open the active skill before running it.";
    if (error.message === "skill_script_unavailable") return "The named script is unavailable at that skill revision.";
  }
  if (code === "LOCAL_BUSY") return "The local sandbox is busy. No new run started.";
  if (["remote_unavailable", "remote_not_approved", "remote_create_unconfirmed", "remote_cleanup_unconfirmed",
    "remote_build_unverified", "remote_stopped", "remote_credential", "remote_execution"].includes(code) ||
    ["LOCAL_CANCELLED", "LOCAL_UNAVAILABLE", "LOCAL_TIMEOUT", "LOCAL_GUEST_FAILED"].includes(code)) return error.message;
  return "The code run could not confirm a result. Check its approvals or use a smaller operation.";
}

const renderPublicPage = [
  'import { chromium } from "playwright";',
  'const browser = await chromium.launch({ headless: true });',
  'try {',
  '  const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" });',
  '  await context.route("**/*", route => route.abort());',
  '  const page = await context.newPage();',
  '  await page.setContent(input.html, { waitUntil: "domcontentloaded", timeout: 8000 });',
  '  finish({ title: (await page.title()).slice(0, 240), text: (await page.locator("body").innerText()).slice(0, 4000) });',
  '} finally { await browser.close(); }',
].join("\n");

const taskStateDigest = state => sha256(JSON.stringify([state.todos ?? [], state.tasks ?? []]));
const nativeBlockers = {
  owner_console_unavailable: "The assistant’s account is not on the active unlocked Mac desktop.",
  desktop_helper_build_failed: "The Mac could not build its desktop helper. Use the verified executable in EA_CODE_HELPER.",
  desktop_helper_unavailable: "The Mac desktop helper is unavailable. Check the configured executable.",
  accessibility_required: "This Mac still needs to grant Accessibility permission to the desktop helper.",
  screen_recording_required: "This Mac still needs to grant Screen Recording permission to the desktop helper.",
  app_not_installed: "The requested app is not installed on the Mac running iPhone Agent.",
  invalid_arguments: "The desktop operation rejected its arguments before approval. Discover its exact schema and correct the arguments.",
  stale_target: "That Mac window or control is no longer valid for this code run. Find the current window again and keep its observation and any approved input in one run.",
  stale_app_process: "The app process changed before input. Find the intended app and window again.",
  stale_window_geometry: "The selected window closed, moved, or resized before input. Observe the current window again.",
  desktop_target_not_frontmost: "The requested app lost focus before input. Bring it forward and recheck the exact window before acting.",
};
const lifeBlockers = {
  life_task_pending: "The Life task was approved and is still pending. Check this task’s receipt before retrying.",
  life_task_outcome_unknown: "The Life task was admitted but its outcome is unknown. Check the task’s receipt before retrying.",
};

async function waitForLifeReceipt(queue, { id, digest, expectedRevision }, signal) {
  const deadline = AbortSignal.any([AbortSignal.timeout(5000), ...[signal].filter(Boolean)]);
  // Join the Life owner's drain when it is already working. The owner's
  // projection refresh may outlast the exact task receipt, so observe that
  // receipt independently of the drain's completion.
  let drainFailed = false;
  void queue.drain({ signal }).catch(() => { drainFailed = true; });
  do {
    const receipt = queue.receipt(id);
    if (!receipt || receipt.id !== id || receipt.digest !== digest || receipt.expectedRevision !== expectedRevision) {
      return { status: "unknown", reason: "life_task_outcome_unknown" };
    }
    if (receipt.status === "confirmed") return { status: "confirmed", queue: receipt };
    if (receipt.status === "unknown") return { status: "unknown", reason: "life_task_outcome_unknown" };
    if (!["admitted", "dispatching"].includes(receipt.status)) {
      return { status: "blocked", reason: "life_task_no_longer_current" };
    }
    if (drainFailed) return { status: "unknown", reason: "life_task_outcome_unknown" };
    if (deadline.aborted) return { status: "unknown", reason: "life_task_pending" };
    await wait(60, undefined, { signal: deadline }).catch(() => {});
  } while (true);
}

function approvalLabel(label, detail) {
  return [label, typeof detail === "string" ? detail.slice(0, 115).replace(/[^\p{L}\p{N} ._/@:+#-]+/gu, " ").trim() : ""]
    .filter(Boolean).join(" ").slice(0, 180);
}

export async function createProductionHarness({ config, ownerStore, mcp, zone = "UTC", scrub = value => value, log = () => {},
  local = createLocalRuntime(), remoteFactory = createRemoteRuntime, registeredOperations = [] }) {
  const skillRoot = join(config.dataDir, "skills");
  const skillStagingRoot = join(config.dataDir, "skill-staging");
  await Promise.all([mkdir(skillRoot, { mode: 0o700, recursive: true }), mkdir(skillStagingRoot, { mode: 0o700, recursive: true })]);
  const store = createHarnessRunStore({ dataDir: config.dataDir, scrub });
  const continuation = createHarnessContinuation({ store, scrub,
    ...(ownerStore?.load ? { readOwnerState: () => ownerStore.load() } : {}) });
  const sessionSeed = randomUUID();
  const liveRuns = new Map();
  const stages = new Map();
  const approvals = new WeakMap();
  const boundWrites = request => request?.context?.verifyAuthorization?.();
  const readCalendar = createHarnessCalendarReader(mcp);
  let worker;
  let life;
  const remoteReady = Boolean(config.remote?.apiKey && config.remote.templateId && config.remote.buildId);
  const approvedInstaller = options => ({
    root: skillRoot, ...options,
    authorize: (binding, context) => context.match(binding) ? boundWrites(context) : false,
    verifyAuthorization: (binding, context) => context.match(binding) ? boundWrites(context) : false,
  });
  const githubHome = homedir();
  const ghArchive = config.gh ? createGitHubSkillArchive({ gh: config.gh, githubHome }) : undefined;
  const skillInstaller = createSkillInstaller(approvedInstaller({ fetchGitArchive: ghArchive, allowBundledOverride: ["thorbit"] }));
  const git = config.checkout ? createGitOperations({
    repositories: { [config.repository]: config.checkout }, gh: config.repository !== "local/selected" ? config.gh : undefined, githubHome,
  }) : [];
  const selectedRepo = git.find(operation => operation.name === "git.status");
  const [httpGet] = createHttpOperations();
  const queueItem = z.strictObject({ id: runIdSchema, digest: digestSchema });

  function queue() {
    if (!life) throw new HarnessOperationBlocked("life_workspace_unavailable");
    return life.queue;
  }

  function currentRun({ runId }) {
    const entry = liveRuns.get(runId);
    if (!entry) throw new HarnessOperationBlocked();
    return entry;
  }

  function remoteFor(runId) {
    return remoteFactory({ ...config.remote, scrub, async authorize({ kind, destination, digest, bytes }, { signal }) {
      if (!hostRemoteName.safeParse(kind).success) return false;
      const result = await liveRuns.get(runId)?.forward(kind, { destination, ...(digest ? { digest, bytes } : {}) }, signal);
      return result?.ok === true;
    } });
  }

  const operations = [
    ...createWorkspaceOperations({ lifeRoot: config.lifeRoot, skillStagingRoot, databases: config.databases })
      .filter(operation => operation.name !== "sqlite.read" || Object.keys(config.databases ?? {}).length),
    ...git, httpGet,
    ...createConnectedHarnessOperations({ validatedReads: selectedConnectedReads(mcp, readCalendar) }),
    ...desktopOperations({ ...config, writeArtifact: store.writeArtifact }),
    ...registeredOperations,
    {
      name: "artifact.save_text", description: "Keep one short selected text result under a local private artifact ID.",
      schema: z.strictObject({ text: z.string().min(1).max(12_000) }), approval: "required", effect: "write",
      async run({ text }, context) {
        if (!await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        return store.writeArtifact({ ...context, mediaType: "text/plain", bytes: Buffer.from(text) });
      },
    },
    {
      name: "artifact.read_text", description: "Reopen a bounded plain-text or JSON slice from an exact owner-scoped artifact reference from an earlier run.",
      schema: z.strictObject({ runId: runIdSchema, artifact: artifactRefSchema,
        offset: z.int().min(0).max(1_048_576).default(0) }),
      approval: "required", effect: "read", allowProceed: false,
      prepare({ runId, artifact, offset }, { actor }) {
        if (!["text/plain", "application/json"].includes(artifact.mediaType)) throw new HarnessOperationBlocked();
        store.readRun({ actor, runId });
        return { service: "Local text artifact " + artifact.artifactId, runId, artifact, offset };
      },
      async run({ runId, artifact, offset }, context) {
        if (!await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        const text = new TextDecoder("utf-8", { fatal: true }).decode(store.readArtifact({ actor: context.actor, runId, ref: artifact }));
        const end = Math.min(text.length, offset + 4000);
        return { text: text.slice(offset, end), nextOffset: end < text.length ? end : null };
      },
    },
    {
      name: "artifact.read_receipt", description: "Read the outcome and verified reference for one exact owner run ID.",
      schema: z.strictObject({ runId: runIdSchema }), approval: "none", effect: "read",
      run({ runId }, { actor }) {
        const receipt = store.readReceipt({ actor, runId });
        return receipt ? { runId, backend: receipt.backend, finishedAt: receipt.finishedAt, outcome: receipt.outcome,
          ...(receipt.result ? { artifacts: receipt.result.artifacts } : {}) } : { outcome: "unavailable" };
      },
    },
    {
      name: "clipboard.read", description: "Read current plain text clipboard content on the owner's Mac when explicitly requested.",
      schema: z.strictObject({}), approval: "required", effect: "read", allowProceed: false,
      prepare(_, context) {
        if (!currentRun(context).scopes.includes("clipboard")) throw new HarnessOperationBlocked();
        return { service: "Mac clipboard" };
      },
      async run(_, context) {
        if (process.platform !== "darwin" || !await canUseConsole()) throw new HarnessOperationBlocked("owner_console_unavailable");
        if (!await context.verifyAuthorization() || context.signal?.aborted) throw new HarnessOperationBlocked();
        const { stdout } = await execBounded("/usr/bin/pbpaste", ["-Prefer", "txt"], {
          env: { LANG: "en_US.UTF-8" }, timeout: 1800, maxBuffer: 6000, signal: context.signal,
        });
        return { text: stdout };
      },
    },
    {
      name: "life.list_queue", description: "Read bounded proposals and current receipts from the local Life inbox.",
      schema: z.strictObject({}), approval: "none", effect: "read",
      run() {
        const current = queue();
        const rows = current.inspect();
        return { proposals: rows.slice(0, 8).map(({ id, digest, name, args }) => ({
          id, digest, name, title: approvalLabel("", args.title ?? args.summary), receipt: current.receipt(id),
        })), count: rows.length };
      },
    },
    {
      name: "life.approve_queue_item", description: "Ask approval for one exact current Life proposal, then admit only that action.",
      schema: queueItem, approval: "required", effect: "write", allowProceed: false, reportsOutcome: true,
      async prepare({ id, digest }) {
        const row = queue().inspect().find(item => item.id === id && item.digest === digest);
        const { state } = await ownerStore.load();
        if (!row) throw new HarnessOperationBlocked("life_proposal_unavailable");
        return { ...row, service: approvalLabel(row.name, row.args.title), taskState: taskStateDigest(state) };
      },
      async run(_, context) {
        const { id, digest, name, taskState } = context.binding;
        const { state, revision: expectedRevision } = await ownerStore.load();
        // The approval itself writes Messages state. Only task-owner changes
        // invalidate the proposed edit at this point. Dispatch uses the exact current revision.
        if (taskStateDigest(state) !== taskState || !await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        const evidence = {};
        approvals.set(evidence, { id, digest, expectedRevision, name, verify: context.verifyAuthorization });
        try {
          const result = await queue().admit({ id, digest, expectedRevision, evidence });
          if (!["admitted", "confirmed", "dispatching"].includes(result.status)) throw new HarnessOperationBlocked();
          return await waitForLifeReceipt(queue(), { id, digest, expectedRevision }, context.signal);
        } finally {
          approvals.delete(evidence);
        }
      },
    },
    {
      name: "life.withdraw_queue_item", description: "Withdraw one exact undispatched Life approval.",
      schema: queueItem, approval: "required", effect: "write", allowProceed: false,
      prepare: ({ id, digest }) => ({ id, digest, service: "Life inbox approval" }),
      async run(args, context) {
        if (!await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        return { withdrawn: queue().revoke(args) };
      },
    },
    {
      name: "skills.inspect", description: "Read the active skill revision before installing a replacement.",
      schema: z.strictObject({ name: packageName }), approval: "none", effect: "read",
      run: (args, context) => skillInstaller.preview(args, context),
    },
    {
      name: "skills.stage", description: "Stage a skill folder by an exact signed-in GitHub commit or an SHA-256-pinned ZIP in local skill staging.",
      schema: z.strictObject({ name: packageName, source: skillSource, replace: folderReplacement.optional() }),
      approval: "required", effect: "write", allowProceed: false,
      prepare: ({ name, source, replace }) => ({
        service: approvalLabel(name, source.kind === "github" ? source.repository + " " + source.commit.slice(0, 12) : source.file),
        ...source, prior: replace ?? null,
      }),
      async run({ name, source, replace }, context) {
        if (!await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        let incoming = source;
        if (source.kind === "zip") {
          const { file, ...fields } = source;
          incoming = { ...fields, bytes: await boundedLocalFile(join(skillStagingRoot, file), 32 * 1024 * 1024) };
        }
        const match = binding => binding.operation === "skill.fetch" && source.kind === "github" &&
          binding.source.repository === source.repository && binding.source.commit === source.commit &&
          binding.source.subfolder === (source.subfolder ?? null) && binding.destination === "api.github.com";
        const result = await skillInstaller.stage({ name, source: incoming, replace }, { ...context, context, match });
        for (const [id, stage] of stages) if (stage.until <= Date.now()) stages.delete(id);
        stages.set(result.stageId, { ...result, source, chatId: context.actor.chatId, session: context.session, until: Date.now() + 600_000 });
        return result;
      },
    },
    {
      name: "skills.install", description: "Publish exactly one previously staged skill folder after its separate approval.",
      schema: z.strictObject({ stageId: runIdSchema }), approval: "required", effect: "write", allowProceed: false,
      prepare({ stageId }, context) {
        const entry = stages.get(stageId);
        if (!entry || entry.chatId !== context.actor.chatId || entry.session !== context.session || entry.until <= Date.now()) {
          throw new HarnessOperationBlocked("staged_skill_unavailable");
        }
        return { name: entry.name, service: approvalLabel(entry.name, "revision " + entry.revision.slice(0, 12)),
          revision: entry.revision, replaces: entry.replaces, source: entry.source, stageId };
      },
      async run({ stageId }, context) {
        const { binding } = context;
        const match = candidate => candidate.operation === "skill.install" && candidate.name === binding.name &&
          candidate.revision === binding.revision && candidate.replaces === binding.replaces &&
          candidate.source.kind === binding.source.kind &&
          (candidate.source.kind === "github" ? candidate.source.commit === binding.source.commit &&
            candidate.source.repository === binding.source.repository : candidate.source.sha256 === binding.source.sha256);
        try {
          return await skillInstaller.install({ stageId }, { ...context, context, match });
        } finally {
          stages.delete(stageId);
        }
      },
    },
    {
      name: "skills.run_script", description: "Admit one exact installed script revision and capability set.",
      schema: z.strictObject({ code: requestedScript, language: languageSchema, capabilities: skillScope }),
      approval: "required", effect: "write", allowProceed: false, backends: ["local", "remote"],
      prepare({ code, language, capabilities }, context) {
        const current = currentRun(context);
        if (!current.script || current.script.revision !== code.revision || current.language !== language) throw new HarnessOperationBlocked();
        return { skill: code.skill, revision: code.revision, capabilities, sourceDigest: sha256(current.source), script: code.script };
      },
      async run({ code, language, capabilities }, context) {
        const current = currentRun(context);
        const match = binding => binding.operation === "skill.script" && binding.skill === code.skill &&
          binding.revision === code.revision && binding.script === code.script && binding.language === language &&
          binding.sourceDigest === context.binding.sourceDigest && binding.backend === context.backend &&
          binding.argsDigest === sha256(JSON.stringify(code.args ?? [])) && JSON.stringify(binding.capabilities) === JSON.stringify(capabilities);
        const syntax = createSkillSyntaxValidator({ backend: "local", runtime: local });
        const installer = createSkillInstaller(approvedInstaller({ checkSyntax: syntax, syntaxBackend: "local" }));
        const resolved = await installer.resolveScript(code, { ...context, context, match, language, scope: capabilities });
        if (resolved.source !== current.source || !await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        return current.execute(resolved.source, resolved.input, new Set(resolved.capabilities), context.signal, resolved.skill);
      },
    },
    ...(remoteReady ? [{
      ...httpGet, name: "browser.read_public_page", backends: ["remote"],
      description: "Render a small exact approved HTTPS page snapshot in the isolated remote browser with network and page JavaScript disabled.",
      async run(args, context) {
        const page = await httpGet.run(args, context);
        if (page.contentType !== "text/html" || typeof page.text !== "string") throw new HarnessOperationBlocked();
        if (!await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        const result = await remoteFor(context.runId).run({ runId: randomUUID(), language: "javascript", source: renderPublicPage,
          input: { html: page.text }, tools: [], signal: context.signal });
        const checked = z.strictObject({ title: z.string().max(240), text: z.string().max(4000) }).safeParse(result);
        if (!checked.success) throw new HarnessOperationBlocked();
        return checked.data;
      },
    }] : []),
    ...hostRemoteName.options.map(name => ({
      name, description: "Authorize one exact provider action or outbound frame for this isolated run.",
      schema: remoteGateSchema, approval: "required", effect: "write", allowProceed: false, backends: ["local", "remote"],
      prepare: ({ destination, ...metadata }) => ({
        service: approvalLabel("E2B api.e2b.app", [destination.templateId, "build", destination.buildId.slice(0, 8),
          destination.sandboxId, destination.path ?? (destination.sequence ? "frame " + destination.sequence : undefined),
          metadata.digest?.slice(0, 12)].filter(Boolean).join(" ")),
        ...destination, ...metadata,
      }),
      async run(_, context) {
        if (!await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        return { authorized: true };
      },
    })),
  ];
  const broker = createHarnessBroker({ store, operations, scrub,
    authorize: continuation.authorize, verifyAuthorization: continuation.verifyAuthorization });
  const permitted = (name, scopes, backend) => {
    const group = name.split(".")[0];
    if (group === "remote" || name === "skills.run_script") return false;
    if (group === "artifact") return scopes.includes("artifact") || name === "artifact.save_text" &&
      ["files", "computer", "code", "sqlite"].some(scope => scopes.includes(scope));
    if (group === "browser") return backend === "remote" && scopes.includes("http") && scopes.includes("remote");
    if (group === "database_v2") return scopes.includes("sqlite");
    if (group === "github") return scopes.includes("git");
    return scopes.includes(group);
  };

  const context = createHarnessAmbientContext({ readAgenda: () => life?.readAgenda(), scrub, zone,
    readRepo: selectedRepo && (async ({ signal }) => {
      const args = { repository: config.repository };
      const binding = await selectedRepo.prepare(args);
      const { status } = await selectedRepo.run(args, { binding, signal });
      const heading = status.split("\n", 1)[0];
      const branch = /^## (?!HEAD\b)(?:No commits yet on |Initial commit on )?([^\s.]+(?:\.(?!\.\.)[^\s.]+)*)/u.exec(heading)?.[1] ?? null;
      return { repository: config.repository, branch };
    }),
  });

  async function run(unparsed, { scopes, hooks, signal }) {
    let owner;
    let record;
    try {
      const request = runCodeSchema.parse(unparsed);
      request.code = normalizeSkillScriptCode(request.code);
      const desktop = scopes.includes("computer") || scopes.includes("clipboard");
      const selected = request.backend === "auto" ? scopes.includes("remote") ? "remote"
        : !desktop && remoteReady && config.preferredBackend === "remote" ? "remote" : "local" : request.backend;
      if (selected === "remote" && (scopes.includes("computer") || scopes.includes("clipboard"))) {
        return { error: "Mac desktop and clipboard work requires the local backend." };
      }
      if (selected === "remote" && !remoteReady) return { error: "Remote execution needs the configured E2B key, template and build. Local runs are available." };
      const script = typeof request.code === "string" ? null : { ...request.code, script: skillScriptName(request.code.script) };
      const loaded = script && await readPinnedScript(script);
      if (script?.skill === "local-browser" && (!scopes.includes("computer") ||
          !loaded.declared.some(name => name.startsWith("computer.")))) {
        return { error: "This Local Browser script needs a local browser request and its declared browser tools. No approval was requested." };
      }
      const source = loaded?.source ?? request.code;
      owner = { kind: "messages", chatId: hooks.permissionChat };
      if (hooks.harnessTurn?.chatId !== owner.chatId || signal?.aborted) return { error: "This code run needs its verified Messages turn." };
      const chatSession = sha256(sessionSeed + ":" + owner.chatId);
      record = store.createRun({ actor: owner, request, backend: selected, source });
      const { runId } = record;
      const service = selected === "local" ? local : remoteFor(runId);
      const bound = continuation.forRun(broker, { actor: owner, runId, backend: selected, session: chatSession, scope: scopes }, hooks.harnessTurn);
      let sequence = 0;
      async function forward(name, args, operationSignal = signal) {
        if (sequence >= maximumOperations) throw new HarnessOperationBlocked("run_operation_limit");
        const reply = await bound.onOperation({ kind: "operation", sequence: ++sequence, name, args }, { signal: operationSignal });
        if (!reply.ok) {
          const reason = /\(([a-z_]+)\)$/u.exec(reply.error)?.[1];
          if (name.startsWith("computer.") && nativeBlockers[reason]) liveRuns.get(runId).lastNativeBlocker = nativeBlockers[reason];
          if (name === "life.approve_queue_item" && lifeBlockers[reason]) liveRuns.get(runId).lastLifeBlocker = lifeBlockers[reason];
        }
        return reply;
      }
      const allowed = bound.tools.filter(tool => permitted(tool.name, scopes, selected));
      const capabilities = loaded ? [...new Set(loaded.declared.filter(name => allowed.some(tool => tool.name === name)))].sort() : [];
      async function execute(program, input, names, runSignal = signal, skill) {
        const exposed = allowed.filter(tool => !names || names.has(tool.name));
        const allowedNames = new Set(exposed.map(tool => tool.name));
        return service.run({ runId, language: request.language, source: program, input, tools: exposed, signal: runSignal, skill,
          async onOperation(frame, { signal: stepSignal } = {}) {
            if (!allowedNames.has(frame.name)) throw new HarnessOperationBlocked();
            const result = await forward(frame.name, frame.args, stepSignal ?? runSignal);
            return { ...result, sequence: frame.sequence };
          },
        });
      }
      liveRuns.set(runId, { source, script, scopes, language: request.language, execute, forward });
      let result;
      if (script) {
        const reply = await forward("skills.run_script", { code: script, language: request.language, capabilities });
        if (!reply.ok) throw new HarnessOperationBlocked(reply.error);
        result = reply.value;
      } else result = await execute(source, null);
      const checked = runResultSchema.safeParse(result);
      if (!checked.success) throw new HarnessOperationBlocked("invalid_run_result");
      const resultData = checked.data;
      const receipt = settle(record, owner, "completed", resultData);
      const finalOperations = new Map(store.readAudit({ actor: owner, runId }).map(event => [event.sequence, event]));
      const entries = [...finalOperations.values()].filter(event => !event.name.startsWith("remote."));
      const counts = {};
      for (const event of entries) counts[event.outcome] = (counts[event.outcome] ?? 0) + 1;
      const audit = entries.length ? { operations: counts,
        recentOperations: entries.slice(-8).map(({ name, outcome }) => ({ name, outcome })) } : {};
      if (receipt.outcome === "unknown") {
        const uncertain = entries.findLast(event => event.outcome === "unknown");
        const target = uncertain?.name === "computer.press" ?
          store.readOperation({ runId, actor: owner, sequence: uncertain.sequence })?.binding?.target : undefined;
        const verifiedReadback = target && entries.some(event =>
          event.sequence > uncertain.sequence && event.name === "computer.observe" && event.outcome === "confirmed" &&
          JSON.stringify(store.readOperation({ runId, actor: owner, sequence: event.sequence })?.binding?.target) === JSON.stringify(target));
        return { runId, backend: selected, outcome: receipt.outcome, ...audit,
          ...(verifiedReadback ? { observationSummary: resultData.summary } : {}),
          error: liveRuns.get(runId)?.lastLifeBlocker ?? (verifiedReadback
            ? "The action receipt is inconclusive. Do not repeat the action. In one concise reply, state what the fresh readback shows that answers the owner’s request. Preserve any exact values they asked for. Leave out raw page text unless requested. Do not claim that the action itself was confirmed."
            : "A tool action’s outcome is unknown. Do not repeat it. Verify the original source before trying again.") };
      }
      return { runId, backend: selected, outcome: receipt.outcome, summary: resultData.summary, artifacts: resultData.artifacts, ...audit };
    } catch (error) {
      const outcome = error?.code?.endsWith("_unconfirmed") ? "unknown" : signal?.aborted ? "cancelled" : "blocked";
      const receipt = record && settle(record, owner, outcome);
      const blocker = record && liveRuns.get(record.runId)?.lastNativeBlocker;
      const lifeBlocker = record && liveRuns.get(record.runId)?.lastLifeBlocker;
      return { ...(record ? { runId: record.runId, backend: record.backend } : {}),
        error: receipt?.outcome === "unknown" ? lifeBlocker ?? "A tool or provider outcome is unknown. Verify the original source before trying again."
          : blocker ?? safeRunError(error) };
    } finally {
      if (record) liveRuns.delete(record.runId);
    }
  }

  function settle({ runId }, actor, outcome, result) {
    try {
      return store.finishRun({ runId, actor, outcome, result });
    } catch {
      try { return store.finishRun({ runId, actor, outcome: "unknown" }); }
      catch { return { outcome: "unknown" }; }
    }
  }

  return {
    continuation, context, run,
    describe(scopes) {
      const signatures = broker.describe(name => permitted(name, scopes, "local") ||
        remoteReady && permitted(name, scopes, "remote"));
      return (signatures.length ? "Available operation signatures (pass only the listed keys, ? means optional): " +
        signatures.join("; ") + "." : "")
        + (scopes.includes("computer") ? [
          " For an open browser, start with computer.windows({app:'chrome'}) or the matching Safari, Opera or Opera GX alias.",
          " For installation checks, computer.inventory takes a nonempty apps list, for example {apps:['chrome']}.",
          " Keep listing, observing, using controls, and checking the result in one run_code program. The owner enables access separately for each browser on this Mac. A saved browser permission covers later browser controls until revoked. A new run invalidates prior window and observation handles. Obtain the owner's separate confirmation for any payment.",
          " Use the exact window handle from windows in computer.observe, then the control path and fresh observation for a press. Use com.apple.MobileSMS for Messages.",
        ].join(" ") : "")
        + (scopes.includes("git") ? config.checkout ? " Owner-selected checkout: " + config.repository + "." : " No owner-selected Git checkout is configured." : "");
    },
    attach(workerInstance) {
      worker = workerInstance;
      try {
        life = createLifeWorkspace({ root: config.lifeRoot, dataDir: config.dataDir,
          readOwnerState: () => ownerStore.load(), readCalendar, scrub, log,
          serializeOwnerState: request => worker.serializeOwnerState(request),
          async verifyQueueAdmission(binding, evidence) {
            const held = approvals.get(evidence);
            return Boolean(held && held.id === binding.id && held.digest === binding.digest &&
              held.expectedRevision === binding.expectedRevision && held.name === binding.name && await held.verify());
          },
        });
        life.start();
      } catch {
        log("The Life workspace could not start. Check the owner-only workspace directory.");
      }
    },
    stop: () => life?.stop(),
    async close() {
      try { await life?.close(); } finally { store.close(); }
    },
  };
}

function readRuntimeConfig(env, argv) {
  const mode = argv[2] ?? "run";
  if (!["check", "check-model", "provision", "run", "try-task"].includes(mode)) {
    throw new SetupError("Use check, check-model, provision, run, or try-task.");
  }
  const runsAssistant = mode === "run" || mode === "try-task";
  const modelConfig = readModelConfiguration(env, { required: mode === "check-model" || runsAssistant });
  if (modelConfig.error) throw new SetupError(modelConfig.error);
  if (mode === "check-model") return { mode, modelConfig };

  const scraperKey = env.MCP_SCRAPER_API_KEY?.trim() || undefined;
  const memorySetting = readMemorySetting(env);
  if (memorySetting.error) throw new SetupError(memorySetting.error);
  const { backend } = memorySetting;
  const owner = env.EA_OWNER_NUMBER;
  const vault = env.EA_STATE_VAULT?.trim() || undefined;
  if (backend === memoryBackend.scraper && !scraperKey) throw new SetupError("Configure MCP_SCRAPER_API_KEY to use the MCP Scraper vault for notes.");
  if (backend === memoryBackend.scraper && mode !== "check" && !vault) throw new SetupError("Configure EA_STATE_VAULT to use the MCP Scraper vault for notes.");
  if ((mode !== "check" || vault) && !imessagePhonePattern.test(owner ?? "")) {
    throw new SetupError("EA_OWNER_NUMBER must be a valid international phone number.");
  }
  const zone = env.EA_TIME_ZONE || "America/Denver";
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    throw new SetupError("EA_TIME_ZONE must be a valid time zone.");
  }

  let namer;
  try {
    namer = ownerNamer(env.EA_OWNER_NAME);
  } catch {
    throw new SetupError("EA_OWNER_NAME must be a plain first name of at most 40 letters.");
  }
  const state = { mode, backend, scraperKey, owner, vault, zone, namer,
    dataDir: env.EA_DATA_DIR || join(homedir(), "Library/Application Support/Executive Text Data"),
    path: env.EA_STATE_PATH || "executive-text/worker-state-v1",
    ownerAbout: (env.EA_OWNER_ABOUT ?? "").replace(/\s+/g, " ").trim().slice(0, 1200) };
  const rowId = (key, fallback) => {
    const supplied = env[key];
    if (supplied === undefined) return fallback;
    const value = Number(supplied);
    if (!/^\d+$/.test(supplied) || !Number.isSafeInteger(value)) {
      throw new SetupError(`${key} must be a nonnegative Messages row ID.`);
    }
    return value;
  };
  if (mode === "provision") return { ...state, baseline: rowId("EA_START_ROWID", null) };
  if (!runsAssistant) return state;

  const transcriptEnabled = env.EA_TRANSCRIPT !== "0";
  const compactAt = Number(env.EA_COMPACT_AT_TOKENS ?? 170_000);
  if (transcriptEnabled && (!Number.isSafeInteger(compactAt) || compactAt < 20_000)) {
    throw new SetupError("EA_COMPACT_AT_TOKENS must be a whole number of at least 20000.");
  }
  const sitePrograms = env.EA_SITE_PROGRAMS?.trim() ? [...new Set(env.EA_SITE_PROGRAMS.split(",").map(name => name.trim()))] : defaultPrograms;
  if (sitePrograms.some(name => !programName.test(name))) {
    throw new SetupError("EA_SITE_PROGRAMS is a comma-separated list of program names, such as git,gh,vercel,netlify.");
  }
  const imageDailyLimit = env.EA_IMAGE_DAILY_LIMIT?.trim() || "50";
  if (!/^\d{1,3}$/.test(imageDailyLimit) || Number(imageDailyLimit) < 1 || Number(imageDailyLimit) > 500) {
    throw new SetupError("EA_IMAGE_DAILY_LIMIT must be a whole number from 1 to 500.");
  }
  const chosenVoiceModel = env.EA_VOICE_MODEL?.trim() || voiceModel;
  if (!modelPattern.test(chosenVoiceModel)) {
    throw new SetupError("EA_VOICE_MODEL must be an OpenRouter transcription model name such as provider/model.");
  }
  let pilotMail;
  if (env.EA_PILOT_MAIL_ALIAS || env.EA_PILOT_MAILGUN_REGION || env.EA_PILOT_MAILGUN_READ_KEY || env.EA_PILOT_MAILGUN_SEND_KEY) {
    try {
      pilotMail = pilotMailConfig({ alias: env.EA_PILOT_MAIL_ALIAS, region: env.EA_PILOT_MAILGUN_REGION,
        readKey: env.EA_PILOT_MAILGUN_READ_KEY, sendKey: env.EA_PILOT_MAILGUN_SEND_KEY });
    } catch {
      throw new SetupError("Pilot mail needs its own address and Mailgun read key. The separate Mailgun sending key is optional.");
    }
  }
  let fileShareOrigin;
  if (env.EA_FILE_SHARE_ORIGIN) {
    try { fileShareOrigin = shareOrigin(env.EA_FILE_SHARE_ORIGIN); }
    catch { throw new SetupError("EA_FILE_SHARE_ORIGIN must be the bare HTTPS origin of the private Files gateway."); }
  }
  return {
    ...state, pilotMail, fileShareOrigin, modelConfig, inspectReplyContext: env.EA_INSPECT_REPLY_CONTEXT === "1", directAfter: rowId("EA_DIRECT_AFTER_ROWID", 0), compactAt, transcriptEnabled,
    harness: mode === "run" ? harnessConfiguration(env, state.dataDir) : undefined,
    binary: configuredImsg(env),
    cloudRequested: Boolean(env.EA_GITHUB_OWNER || env.EA_VERCEL_SCOPE),
    githubOwner: env.EA_GITHUB_OWNER || "",
    vercelScope: env.EA_VERCEL_SCOPE || "",
    tryTask: (env.EA_TRY_TASK || "Morning rundown").toLowerCase(),
    autonomyEnabled: env.EA_AUTONOMY === "1",
    logUsage: env.EA_LOG_USAGE === "1",
    tapbacksEnabled: env.EA_TAPBACK === "1",
    judgeEnabled: env.EA_JUDGE !== "0",
    sitesEnabled: env.EA_SITES !== "0",
    filesEnabled: env.EA_FILES !== "0",
    voiceEnabled: env.EA_VOICE !== "0",
    mediaEnabled: env.EA_MEDIA !== "0",
    presence: env.EA_PRESENCE === "1" ? presenceLevel.full : env.EA_PRESENCE === "read" ? presenceLevel.read : null,
    voiceTranscribes: env.EA_VOICE_TRANSCRIBE !== "0",
    voiceModel: chosenVoiceModel,
    agentsEnabled: env.EA_AGENTS === "1",
    thorbitEnabled: env.EA_THORBIT !== "0",
    sitePrograms,
    falKey: env.FAL_KEY?.trim() ?? "",
    imageDailyLimit: Number(imageDailyLimit),
  };
}

export async function main({ shutdownTimeoutMs, cloudRoot = fileURLToPath(new URL("./cloud-drafts/", import.meta.url)) } = {}) {
  const ownerEnv = await readOwnerCredentials(process.env);
  const runtimeEnv = credentialRuntimeEnv(process.env, ownerEnv.values);
  const config = readRuntimeConfig(runtimeEnv, process.argv);
  const { mode, backend, zone, path, modelConfig, scraperKey, owner, vault, baseline, directAfter, binary, dataDir } = config;
  const { model, descriptor, keys } = modelConfig ?? {};
  const diagnosticsDir = mode === "run" ? join(dataDir, "diagnostics") : undefined;
  const contextInspection = config.inspectReplyContext && diagnosticsDir ? createContextInspection({ dir: diagnosticsDir, log }) : undefined;
  const journal = diagnosticsDir ? createFailureJournal({ dir: diagnosticsDir, zone, log }) : undefined;
  const recordFailure = journal?.record ?? (() => {});
  if (descriptor) {
    const safeModel = Object.values(keys).filter(Boolean).reduce((name, key) => name.split(key).join("[key]"), model);
    log(`Model: ${descriptor.label} ${safeModel}.`);
  }
  if (mode === "check-model") {
    const { complete } = createProviderModels(modelConfig);
    const name = "report_ready";
    const tools = [{ type: "function", function: {
      name, description: "Report readiness.", parameters: z.toJSONSchema(readinessArguments, { io: "input" }),
    } }];
    const result = await complete([{ role: "user", content: "Call report_ready with no arguments." }], tools)
      .catch(error => { throw new SetupError(error.status
        ? `Model readiness check failed (HTTP ${error.status}).` : "The model readiness check did not complete."); });
    const call = result.tool_calls?.[0];
    let args;
    if (typeof call?.function?.arguments === "string") {
      try { args = JSON.parse(call.function.arguments); } catch { /* An invalid reply cannot prove readiness. */ }
    }
    if (call?.type !== "function" || typeof call.id !== "string" || !call.id.trim() ||
        call.function?.name !== name || !readinessArguments.safeParse(args).success) {
      throw new SetupError("Model did not perform the test tool call.");
    }
    log("Model tool call verified.");
    return;
  }
  const effects = new AbortController();
  let cloud;
  if ((mode === "run" || mode === "try-task") && config.cloudRequested) {
    try {
      cloud = createCloud({
        root: cloudRoot,
        githubOwner: config.githubOwner,
        vercelScope: config.vercelScope,
        signal: mode === "run" ? effects.signal : undefined,
      });
    } catch {
      throw new SetupError("Check EA_GITHUB_OWNER and EA_VERCEL_SCOPE.");
    }
  }
  if (mode === "run") {
    await access(binary, constants.X_OK).catch(() => { throw new SetupError("IMSG_BIN must point to an executable imsg."); });
  }

  const withoutScraper = () => {
    log("MCP Scraper is not connected; running without it. Features that need it are off.");
    return createNullMcpClient();
  };
  let mcp;
  let connectionFailed = false;
  if (scraperKey) {
    mcp = await connectScraper(scraperKey, fetch, {
      onDiscoveryFailure(reason) {
        if (["protocol", "tools", "metadata", "cursor", "http", "timeout", "unavailable"].includes(reason)) {
          recordFailure("mcp_discovery_failed");
          log(`MCP tool discovery refresh failed (${reason}).`);
        }
      },
    }).then(client => Object.assign(client, { connected: true }), () => {
      recordFailure("mcp_discovery_failed");
      if (backend === memoryBackend.scraper) throw new SetupError("MCP Scraper connection failed. Check credentials and network.");
      connectionFailed = true;
      return withoutScraper();
    });
  } else {
    mcp = withoutScraper();
  }
  const knownPaths = listKnownMemoryPaths({ packetNames, statePath: path, ownerContextPath, taskListPath });
  const pendingStandingCleanup = await createPacketCleanupFence(dataDir).read();
  const { memoryPort, replicated, database: notesDatabase, noteExports, conflictCopies } = chooseMemoryBackend({
    backend, mcp, vault, dataDir, log,
    paths: knownPaths, heldPaths: pendingStandingCleanup.map(({ name }) => packetCleanupPath(name)),
  });
  if (connectionFailed && vault && backend === memoryBackend.auto && !(await hasSavedNotes(memoryPort, knownPaths))) {
    throw new SetupError(restoreFailedMessage);
  }
  await replicated?.start().catch(error => { throw error.message === restoreFailedMessage ? new SetupError(error.message) : error; });
  const store = memoryStore(memoryPort, { vault, path, owner, zone });
  const abort = new AbortController();
  let stopService;
  const stop = () => {
    if (abort.signal.aborted) return;
    abort.abort();
    stopService?.();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  let timer;
  let selfTimer;
  let diagnosticsTimer;
  let durableMemory;
  let harness;
  try {
    if (mode === "check") {
      if (mcp.connected) log(`MCP Scraper connected. Available read tools: ${mcp.reads.map(tool => tool.name).join(", ")}.`);
      if (vault) {
        await store.load();
        await loadOwnerContext(memoryPort, vault);
        log("iPhone AI Agent state and Alex’s assistant context verified.");
      }
      await replicated?.flushNow();
      return;
    }
    if (mode === "provision") {
      const { outcome } = await store.provision(baseline);
      log(outcome === "created" ? "iPhone AI Agent state provisioned and read back."
        : "iPhone AI Agent state was already provisioned and verified.");
      const about = `The owner's name is ${config.namer.name}.${config.ownerAbout ? ` In their own words: ${config.ownerAbout}` : " Nothing else has been written down about them yet."}`;
      const context = await ensureOwnerContext(memoryPort, vault, about).catch(() => {
        throw new SetupError("The owner context note could not be created in the vault. Check that the vault exists and the key can write to it.");
      });
      log(context === "created" ? "Owner context note created." : "Owner context note already present.");
      await replicated?.flushNow();
      return;
    }

    const opening = await store.load();
    let { state } = opening;
    if (config.autonomyEnabled) {
      const { changed, seeds } = seedSchedules(state, Date.now());
      if (mode === "run") {
        if (changed) {
          const saved = await store.save(state, opening.revision).catch(() => {
            throw new SetupError("The assistant's standing schedule changes could not be confirmed.");
          });
          state = saved.state;
        }
        for (const { key, status } of seeds) {
          if (status === "created") log(`Standing schedule ${key} added.`);
          if (status === "existing") log(`Standing schedule ${key} recognized.`);
          if (status === "deferred") log(`Standing schedule ${key} deferred because schedule capacity is unavailable.`);
        }
      }
    }
    const ownerContextStore = await openOwnerContext(memoryPort, vault);
    const nativeEffectHelper = await verifyMessageEffectSetup(runtimeEnv).catch(() => {
      log("Native Messages effects could not be started. Check local dependencies and the configured helper.");
      return undefined;
    });
    const messages = macMessages(binary, owner, { intakeSignal: abort.signal, effectSignal: effects.signal, nativeEffectHelper, log });
    const ledger = createLedger({ dir: join(dataDir, "usage"), log });
    useSkillHome(join(dataDir, "skills"));
    if (!config.thorbitEnabled) hideSkills(["thorbit"]);
    const stdioServers = process.env.EA_STDIO_SERVERS !== "0";
    const credentials = createCredentials({ dataDir, ownerEnv, secureEntry: true,
      configured: Object.fromEntries(configuredCredentialNames.map(name => [name, runtimeEnv[name]])) });
    const credentialFile = ownerCredentialPath(process.env);
    const credentialIntake = createCredentialIntake({ path: credentialFile, saved: credentials.rememberOwnerValue });
    await credentials.ready();
    const servers = createServers({ dir: dataDir, log, presets: config.thorbitEnabled ? thorbitPresets : [], workbench: join(dataDir, "workbench"), credentials, stdio: stdioServers });
    withoutSavedValues = credentials.scrub;
    const sites = config.sitesEnabled ? createSites({ roots: { artifact: join(dataDir, "artifacts"), site: join(dataDir, "sites") }, programs: config.sitePrograms,
      workbench: join(dataDir, "workbench"), protectedFolders: [dataDir, dirname(credentialFile)], credentials, tokenRoutes: cloud ? ["github", "vercel"] : [], tokenRun: cloud?.read,
      repositoryGit: cloud?.repositoryGit, resolveVercelTarget: cloud?.resolveVercelTarget,
      readProductionTargets: async () => (await store.load()).state.autonomy?.settings?.siteProductionTargets }) : undefined;
    const files = config.filesEnabled ? createFileTools({ protectedFolders: [dataDir, dirname(credentialFile)] }) : [];
    const images = createImageTools({ key: config.falKey, credentials, sites, ledger, dailyLimit: config.imageDailyLimit });
    const tailscale = createTailscale({});
    const agents = createCodingAgents({ dataDir, credentials, readOwnerState: async () => (await store.load()).state, enabled: config.agentsEnabled, tailscale });
    void servers.ready().catch(() => log("The added MCP servers could not be loaded."));
    const hub = withServers(mcp, servers);
    const tried = [];
    const refused = new Set();
    const spent = { calls: 0, promptTokens: 0, cost: 0 };
    useOwnerName(config.namer.text);
    const configuredModels = createProviderModels(modelConfig, {
      onUsage: (providerId, usage, ms, used) => {
        const { promptTokens, completionTokens, cachedTokens, cost } = readProviderUsage(providerId, usage);
        spent.calls += 1;
        spent.promptTokens += promptTokens;
        spent.cost += cost ?? 0;
        const ledgerUsage = usage && { ...usage, ...((usage.cache_read_input_tokens !== undefined && !usage.prompt_tokens_details)
          ? { prompt_tokens_details: { cached_tokens: cachedTokens } } : {}) };
        ledger.record({ model: providerId === "openrouter" ? used : `${providerId}:${used}`, usage: ledgerUsage, ms });
        if (config.logUsage && promptTokens) log(`Model call: ${promptTokens} prompt tokens, ${cachedTokens} read from cache, ${completionTokens} out, ${((ms ?? 0) / 1000).toFixed(1)}s.`);
      },
      onRetry: (allowance, usage) => log(`The model stopped for length after ${usage?.completion_tokens ?? "an unknown number of"} output tokens${allowance ? ` with a ${allowance} allowance` : " with no cap set"}.`),
    });
    const answer = config.namer.complete(configuredModels.complete);
    const complete = mode !== "try-task" ? answer : async (...args) => {
      for (const item of Array.isArray(args[0]) ? args[0] : []) {
        if (item?.role !== "tool" || typeof item.content !== "string" || !item.content.startsWith('{"error"')) continue;
        try { refused.add(String(JSON.parse(item.content).error).slice(0, 300)); } catch { refused.add("an error that could not be read"); }
      }
      const reply = await answer(...args);
      for (const call of reply?.tool_calls ?? []) tried.push(call.function?.name);
      return reply;
    };
    const choiceJudge = config.judgeEnabled ? createChoiceJudge({ complete: (...args) => during("decisions", () => answer(...args)), log }) : undefined;
    const jev = config.judgeEnabled && keys.openrouter
      ? createJudge({ key: keys.openrouter, log, onUsage: usage => ledger.record({ kind: "decisions", model: "jev", usage }) })
      : undefined;
    const judge = descriptor.decisionsEndpoint && jev ? jev : choiceJudge;
    const limit = config.transcriptEnabled ? await readCompactionLimit({
      limit: config.compactAt, model, catalog: configuredModels.catalogs[descriptor.id], log,
    }) : config.compactAt;
    durableMemory = createDurableMemory({
      dataDir, notesDatabase, complete, loadSkillFor: skill => loadSkill.run({ skill }),
      scrub: credentials.scrub, signal: effects.signal, log,
      ownerTurnIsCurrent: config.transcriptEnabled ? turn => transcript.ownerTurnIsCurrent(turn) : undefined,
    });
    const durableStore = durableMemory?.store;
    const transcript = config.transcriptEnabled ? createTranscript({ dir: dataDir, limit, beforeArchive: durableMemory?.beforeArchive, log }) : undefined;
    const backfillMemory = durableMemory && (() => durableMemory.backfill(transcript?.readArchive));
    await transcript?.load().catch(() => { throw new SetupError("The conversation transcript folder could not be opened."); });
    const captureRecentMemory = durableMemory && transcript && (() => durableMemory.captureRecentMemory(transcript.readRecentOwnerTurns));
    const readRecentMemoryPending = durableMemory && transcript && (limit => transcript.readRecentOwnerTurns(durableMemory.readRecentThrough(), limit));
    const autonomy = config.autonomyEnabled ? createAutonomy({
      mcp, memoryPort, vault, complete, durableStore, backfillMemory, zone, playbooks: filterAvailablePlaybooks(prompts.playbooks ?? {}, name => hub.has?.(name) ?? false), log,
      readOwnerContext: ownerContextStore.current, ownerContextStore, noteExports, replicated, conflictCopies,
      recordDiagnostic: recordFailure,
      captureRecentMemory, readRecentMemoryPending, recentMemorySignal: abort.signal,
      skills: async () => (await skillCatalog()).filter(skill => !skill.manual),
      conversation: transcript ? () => transcript.status() : undefined, judge,
      dataDir, defaultProvider: descriptor.id, usualModel: model, modelCatalogs: configuredModels.catalogs,
    }) : undefined;
    if (autonomy) await autonomy.start();
    const transcribe = config.voiceTranscribes && keys.openrouter ? createTranscriber({ key: keys.openrouter, model: config.voiceModel,
      onUsage: usage => ledger.record({ kind: "voice", model: config.voiceModel, usage }) }) : undefined;
    const media = config.mediaEnabled && mode === "run" ? createMedia({ owner, log, transcribe }) : undefined;
    if (config.harness) {
      const input = config.harness;
      const operations = [];
      const selectedSecrets = [...Object.values(keys), input.remote.apiKey, scraperKey, config.falKey, config.pilotMail?.readKey, config.pilotMail?.sendKey]
        .filter(value => typeof value === "string" && value.length >= 6);
      const scrub = value => selectedSecrets.reduce((safe, secret) => safe.split(secret).join("[protected]"), credentials.scrub(value));
      if (input.packageManifest) {
        try {
          const plan = await thorbitPackagePlan({ manifestPath: input.packageManifest });
          await access(input.packagePython, constants.X_OK);
          operations.push(createDatabaseV2ProjectRead({ plan, python: input.packagePython }));
        } catch {
          log("Database v2 was not enabled. Check the private package manifest and selected Python runtime.");
        }
      }
      if (!input.gh) {
        const candidates = ["/opt/homebrew/bin/gh", "/usr/local/bin/gh"];
        for (const candidate of candidates) {
          if (await access(candidate, constants.X_OK).then(() => true, () => false)) {
            input.gh = candidate;
            break;
          }
        }
      }
      harness = await createProductionHarness({ config: input, ownerStore: store, mcp, zone, scrub, log, registeredOperations: operations });
    }
    const pilotMail = createPilotMail({ config: config.pilotMail });
    const expenseShare = createShareApproval({ origin: config.fileShareOrigin, dataDir });
    const expenseShareManagement = createShareManagement({ dataDir });
    const permissionRouter = createPermissionRouter({ adapters: [localPermissionCheck, localStandingPermissionCheck, pilotMail?.adapter, expenseShare, expenseShareManagement.revoke,
      createGmailFilingApproval(hub), harness?.continuation.adapter].filter(Boolean) });
    const assistant = createAssistant({ permissionRouter, pilotMail, expenseSharing: Boolean(expenseShare), expenseShareManagement, mcp: hub, statePath: path, durableStore, forgetDurableMemory: durableMemory?.forget, ownerContext: ownerContextStore.current, complete, defaultProvider: descriptor.id, cloud, sites, images, files, credentials, agents, tailscale, autonomy, transcript, judge, paymentJudge: jev, codingChatJudge: choiceJudge, ledger, accountUsage: createAccountUsageReader({ providerId: descriptor.id, key: keys[descriptor.id] }), zone, log, recordFailure, contextInspection, harness,
      readApprovalMode: async () => ownerApprovalMode((await store.load()).state),
      extras: [...serverTools(servers, credentials, { stdio: stdioServers }), ...skillTools(), ...(media?.tools({ complete }) ?? [])], toolbox: createToolbox({ catalog: () => hub.catalog, dir: dataDir, log }) });
    if (mode === "try-task") {
      const scheduledTask = state.tasks.find(task => task.category !== "reminder" && task.title.toLowerCase() === config.tryTask);
      if (!scheduledTask) throw new SetupError("No scheduled task has that title.");
      const started = Date.now();
      const result = await assistant.run(structuredClone(state), { ...scheduledTask, nextAt: started });
      process.stdout.write(JSON.stringify({ task: scheduledTask.title, seconds: Math.round((Date.now() - started) / 1000), disposition: result?.disposition ?? null,
        message: result?.message ?? null, tools: tried, toolErrors: [...refused], modelCalls: spent.calls, promptTokens: spent.promptTokens, cost: Number(spent.cost.toFixed(4)) }) + "\n");
      return;
    }
    if (abort.signal.aborted) return;
    const worker = createWorker({
      store, assistant, send: messages.send, log, recordFailure, zone, publishSite: cloud?.publish, autonomy, agents, permissionRouter,
      harnessContinuation: harness?.continuation,
      sendEffect: messages.sendEffect && (async args => await canUseConsole() ? messages.sendEffect(args) : "not-sent"),
      initialOwnerSettlement: state,
      react: config.tapbacksEnabled ? async (...args) => await canUseConsole() ? messages.react(...args) : "unavailable" : undefined,
      presence: config.presence ? createPresence({ owner, level: config.presence, log, recordFailure, canUseConsole }) : undefined,
      preservesDesktop: text => harness?.context.scopes(text).includes("computer") === true,
      transcript, checkpoint: (plan, extra) => during("compaction", () => writeCheckpoint({ complete, plan, judge, ...extra })), judge,
      captureOwnerTurn: transcript ? durableMemory?.captureOwnerTurn : undefined,
      forgetPlan: createForgetService({ dataDir, durableMemory, transcript, autonomy }),
      writeCheckIn: assistant.checkIn,
      credentialIntake,
      parallelRequests: true,
      summarize: plan => during("compaction", () => summarizeCheckpoint(complete, plan)),
      connectGmail: mcp.connected ? () => startGmailConnection(scraperKey) : undefined,
      countGmail: mcp.connected ? async () => {
        const { connections, omittedConnections } = await gmailConnectionInventory(scraperKey);
        return { count: connections.length, omittedConnections };
      } : undefined,
    });
    harness?.attach(worker);

    const timerFailed = event => {
      recordFailure("timer_failed");
      logTimerFailure(event);
    };
    timer = startLocalTimer(worker.tick, timerFailed, { timerId: "scheduled-task", isWorkerStateUnavailable });
    void worker.compactHistory();
    if (autonomy) selfTimer = startLocalTimer(worker.autonomyTick, timerFailed, { timerId: "autonomy", isWorkerStateUnavailable });
    if (journal) diagnosticsTimer = startLocalTimer(createNightlyDiagnostics({ dir: diagnosticsDir, journal, zone,
      signal: abort.signal, scrub: credentials.scrub, complete: (...args) => during("diagnostics", () => complete(...args)),
    }), () => {
      recordFailure("nightly_report_failed");
      log("The nightly diagnostic report could not be saved.");
    }, { timerId: "diagnostics" });
    log("iPhone AI Agent is watching for owner iMessages.");
    const stopWithFailure = message => {
      if (!process.exitCode) log(message);
      process.exitCode = 1;
      stop();
    };
    const voice = config.voiceEnabled ? createVoiceMessages({ log, transcribe, missingOpenRouterKey: config.voiceTranscribes && !keys.openrouter }) : undefined;
    const intake = createMessagesIntake({
      cursor: state.cursor,
      signal: abort.signal,
      baseline: worker.baseline,
      route: watchEvent => ownerRoute(watchEvent, { owner, directAfter, voice, media, signal: abort.signal }),
      verifyChat: messages.verifyChat,
      observeAdmission: ({ total, verification }) => {
        if (total >= 1_000) log(`Owner Messages admission: ${Math.round(total)}ms, chat verification ${Math.round(verification)}ms.`);
      },
      admit: ({ rowId, text, chatId }, ownerText) => worker.arrive(rowId, text, { chatId, ownerText }),
      admitVerifiedText: ({ rowId, text, chatId }) => credentialEntry(text)
        ? worker.arrive(rowId, text, { chatId, verifiedOwnerText: true }) : undefined,
      wakeTimers() {
        timer.wake();
        selfTimer?.wake();
      },
      fail: message => { recordFailure("watcher_failed"); stopWithFailure(message); },
    });
    const watching = messages.watch(state.cursor, intake.receiveWatchEvent, abort.signal,
      () => log("Messages watcher skipped a malformed frame.")).then(stop, () => {
      if (!abort.signal.aborted) {
        recordFailure("watcher_failed");
        stopWithFailure("Messages watcher stopped unexpectedly.");
      }
    });
    const draining = new Promise(resolve => {
      stopService = () => {
        const timerStops = Promise.all([timer?.stop(), selfTimer?.stop(), diagnosticsTimer?.stop(), harness?.stop()]);
        resolve(worker.shutdown({ timeoutMs: shutdownTimeoutMs, waitFor: [watching, timerStops, intake.settled()] }));
      };
    });
    const outcome = await draining;
    if (outcome.disposition === "timeout") {
      effects.abort();
      process.exitCode = 1;
      const [messageCleanup, cloudCleanup] = await Promise.allSettled([messages.settleChildren(), cloud?.settleChildren()]);
      if (messageCleanup.status === "rejected") log("Messages subprocess cleanup could not be confirmed.");
      if (cloudCleanup.status === "rejected") log("Cloud subprocess cleanup could not be confirmed.");
      await new Promise(resolve => log("Messages shutdown timed out. Worker work remains unresolved.", resolve));
      process.exit(1);
    }
    if (outcome.disposition === "failed") {
      stopWithFailure("Messages worker shutdown could not confirm completion.");
    }
    if (!process.exitCode) log("Messages watcher stopped on request.");
  } finally {
    stop();
    try {
      await replicated?.flushNow();
    } finally {
      replicated?.stop();
      await harness?.close();
      await durableMemory?.close();
      notesDatabase?.close();
      await Promise.all([journal?.drain(), contextInspection?.drain()]);
    }
    process.removeListener("SIGTERM", stop);
    process.removeListener("SIGINT", stop);
  }
}

function reportFailure(error) {
  // Keep command-line errors compact. Provider errors can contain user data.
  if (error instanceof SetupError || error instanceof WorkerStateError) log(error.message);
  else log("iPhone AI Agent stopped. Check its configuration, Messages access and MCP Scraper connection.");
  process.exitCode = 1;
}

if (import.meta.main ?? (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]))) {
  void main().catch(reportFailure);
}
