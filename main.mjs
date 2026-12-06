import { fileURLToPath } from "node:url";
import { createAutonomy, seedUser } from "./autonomy/create-autonomy.mjs";
import { createCloud } from "./cloud/create-cloud.mjs";
import { createSites } from "./cloud/sites.mjs";
import { createImageTools } from "./adapters/fal-images.mjs";
import { createFileTools } from "./adapters/local-files.mjs";
import { createCredentials } from "./adapters/credentials.mjs";
import { createCodingAgents } from "./adapters/coding-agents.mjs";
import { createTailscale } from "./adapters/tailscale.mjs";
import { defaultPrograms, programName } from "./cloud/site-command-rules.mjs";
import { ownerNamer } from "./assistant/owner-name.mjs";
import * as prompts from "./packets/plain-prompt.mjs";
import { hideSkills, loadSkill, skillCatalog, skillTools, useOwnerName, useSkillHome } from "./skill-system/skills.mjs";
import { createServers, serverTools, withServers } from "./adapters/mcp-servers.mjs";
import { thorbitPresets } from "./adapters/thorbit-servers.mjs";
import { createJudge } from "./permission/create-judge.mjs";
import { ownerApprovalMode } from "./permission/owner-approval.mjs";
import { createChoiceJudge } from "./permission/create-choice-judge.mjs";
import { createLedger, during } from "./ledger/create-ledger.mjs";
import { createTranscript } from "./history/create-transcript.mjs";
import { writeCheckpoint } from "./history/checkpoint-authoring.mjs";
import { homedir } from "node:os";
import { join } from "node:path";
import { summarizeCheckpoint } from "./history/compaction.mjs";
import { createToolbox } from "./assistant/create-toolbox.mjs";
import { constants, realpathSync } from "node:fs";
import { access } from "node:fs/promises";
import { z } from "zod";
import { createAssistant } from "./assistant/create-assistant.mjs";
import { createMessagesIntake } from "./imessage/create-messages-intake.mjs";
import { createMessagesWorker } from "./imessage/create-messages-worker.mjs";
import { connectScraper } from "./adapters/mcp-client.mjs";
import { gmailConnectionInventory, startGmailConnection } from "./adapters/gmail-onboarding.mjs";
import { ensureOwnerContext, loadOwnerContext, memoryStore, ownerContextPath, WorkerStateError, isWorkerStateUnavailable } from "./adapters/memory-store.mjs";
import { createNullMcpClient } from "./adapters/create-null-mcp-client.mjs";
import { taskListPath } from "./autonomy/on-time.mjs";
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
import { createFailureJournal } from "./diagnostics/failure-journal.mjs";
import { createNightlyDiagnostics } from "./diagnostics/nightly-report.mjs";
import { createWorker } from "./worker/create-worker.mjs";
import { startWebChannel } from "./web/web-channel.mjs";
import { readWebConfig } from "./web/web-config.mjs";
import { openWebStore } from "./web/web-store.mjs";
import { webChatInstructions, webToolAllowed } from "./web/web-tools.mjs";
import { generatePushKeys } from "./web/web-push.mjs";
import { prepareWebMedia } from "./web/web-media.mjs";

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

function readRuntimeConfig(env, argv) {
  const mode = argv[2] ?? "run";
  const dataDir = env.EA_DATA_DIR || join(homedir(), "Library/Application Support/Executive Text Data");
  if (mode === "web-push-keys") return { mode };
  if (mode === "web-recover") {
    if (argv.length !== 4 || !["--keep-history", "--archive-history"].includes(argv[3])) {
      throw new SetupError("Choose web-recover --keep-history or web-recover --archive-history.");
    }
    return { mode, dataDir, archive: argv[3] === "--archive-history" };
  }
  if (mode === "web-pair" || mode === "web-revoke") return { mode, dataDir };
  if (!["check", "check-model", "provision", "run", "try-task"].includes(mode)) {
    throw new SetupError("Use check, check-model, provision, run, try-task, web-pair, web-revoke, web-recover, or web-push-keys.");
  }
  const runsAssistant = mode === "run" || mode === "try-task";
  const modelConfig = readModelConfiguration(env, { required: mode === "check-model" || runsAssistant });
  if (modelConfig.error) throw new SetupError(modelConfig.error);
  if (mode === "check-model") return { mode, modelConfig };

  const scraperKey = env.MCP_SCRAPER_API_KEY?.trim() || undefined;
  const memorySetting = readMemorySetting(env);
  if (memorySetting.error) throw new SetupError(memorySetting.error);
  const { backend } = memorySetting;
  const imessageEnabled = env.EA_IMESSAGE !== "0";
  const owner = env.EA_OWNER_NUMBER || (imessageEnabled ? undefined : "web-owner");
  const vault = env.EA_STATE_VAULT?.trim() || undefined;
  if (backend === memoryBackend.scraper && !scraperKey) throw new SetupError("Configure MCP_SCRAPER_API_KEY to use the MCP Scraper vault for notes.");
  if (backend === memoryBackend.scraper && mode !== "check" && !vault) throw new SetupError("Configure EA_STATE_VAULT to use the MCP Scraper vault for notes.");
  if (imessageEnabled && (mode !== "check" || vault) && !imessagePhonePattern.test(owner ?? "")) {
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
  const state = { mode, backend, scraperKey, owner, vault, zone, namer, dataDir,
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

  let web;
  let webError;
  if (mode === "run") {
    try { web = readWebConfig(env); } catch (error) {
      if (!imessageEnabled) throw new SetupError(error.message);
      webError = error.message;
    }
    if (!imessageEnabled && !web) throw new SetupError("Set EA_WEB_ORIGIN to enable the web app when iMessage is off.");
  }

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
  return {
    ...state, modelConfig, directAfter: rowId("EA_DIRECT_AFTER_ROWID", 0), compactAt, transcriptEnabled, imessageEnabled, web, webError,
    binary: env.IMSG_BIN || "/opt/homebrew/bin/imsg",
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
  const config = readRuntimeConfig(process.env, process.argv);
  const { mode, backend, zone, path, modelConfig, scraperKey, owner, vault, baseline, directAfter, binary, dataDir } = config;
  if (mode === "web-push-keys") {
    const { publicKey, privateKey } = generatePushKeys();
    process.stdout.write(`EA_WEB_PUSH_PUBLIC_KEY=${publicKey}\nEA_WEB_PUSH_PRIVATE_KEY=${privateKey}\n`);
    return;
  }
  if (["web-pair", "web-revoke", "web-recover"].includes(mode)) {
    const webStore = openWebStore(dataDir);
    try {
      if (mode === "web-pair") {
        const code = webStore.createPairing();
        if (!code) throw new SetupError("The web app is already paired with its owner.");
        process.stdout.write(code + "\n");
      } else if (mode === "web-recover") {
        const recovery = webStore.recoverOwner({ archive: config.archive });
        if (!recovery) throw new SetupError("There is no paired owner. Run web-pair to make a setup code.");
        if (recovery.archived) process.stderr.write(`Prior web inbox saved in ${recovery.archived} tables.\n`);
        process.stdout.write(recovery.code + "\n");
      } else {
        webStore.revokeAll();
        process.stdout.write("Web sessions revoked.\n");
      }
    } finally {
      webStore.close();
    }
    return;
  }
  if (config.webError) log(`Web app disabled. ${config.webError}`);
  const { model, descriptor, keys } = modelConfig ?? {};
  const diagnosticsDir = mode === "run" ? join(dataDir, "diagnostics") : undefined;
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
  if (mode === "run" && config.imessageEnabled) {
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
  const { memoryPort, replicated, database: notesDatabase } = chooseMemoryBackend({
    backend, mcp, vault, dataDir, log,
    paths: knownPaths,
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
  let webStore;
  let webChannel;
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
    const ownerContext = await loadOwnerContext(memoryPort, vault);
    const messages = config.imessageEnabled
      ? macMessages(binary, owner, { intakeSignal: abort.signal, effectSignal: effects.signal, log }) : undefined;
    const ledger = createLedger({ dir: join(dataDir, "usage"), log });
    useSkillHome(join(dataDir, "skills"));
    if (!config.thorbitEnabled) hideSkills(["thorbit"]);
    const stdioServers = process.env.EA_STDIO_SERVERS !== "0";
    const credentials = createCredentials({ dataDir });
    await credentials.ready();
    const servers = createServers({ dir: dataDir, log, presets: config.thorbitEnabled ? thorbitPresets : [], workbench: join(dataDir, "workbench"), credentials, stdio: stdioServers });
    withoutSavedValues = credentials.scrub;
    const sites = config.sitesEnabled ? createSites({ roots: { artifact: join(dataDir, "artifacts"), site: join(dataDir, "sites") }, programs: config.sitePrograms,
      workbench: join(dataDir, "workbench"), protectedFolders: [dataDir], credentials, tokenRoutes: cloud ? ["github", "vercel"] : [], tokenRun: cloud?.read,
      repositoryGit: cloud?.repositoryGit, resolveVercelTarget: cloud?.resolveVercelTarget,
      readProductionTargets: async () => (await store.load()).state.autonomy?.settings?.siteProductionTargets }) : undefined;
    const files = config.filesEnabled ? createFileTools({ protectedFolders: [dataDir] }) : [];
    const images = createImageTools({ key: config.falKey, credentials, sites, ledger, dailyLimit: config.imageDailyLimit });
    const tailscale = createTailscale({});
    const agents = createCodingAgents({ dataDir, credentials, enabled: config.agentsEnabled, tailscale });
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
    const judge = !config.judgeEnabled ? undefined : descriptor.decisionsEndpoint && keys.openrouter
      ? createJudge({ key: keys.openrouter, log, onUsage: usage => ledger.record({ kind: "decisions", model: "jev", usage }) })
      : createChoiceJudge({ complete: (...args) => during("decisions", () => answer(...args)), log });
    const limit = config.transcriptEnabled ? await readCompactionLimit({
      limit: config.compactAt, model, catalog: configuredModels.catalogs[descriptor.id], log,
    }) : config.compactAt;
    durableMemory = createDurableMemory({
      dataDir, notesDatabase, complete, loadSkillFor: skill => loadSkill.run({ skill }),
      scrub: credentials.scrub, signal: effects.signal, log,
    });
    const durableStore = durableMemory?.store;
    const transcript = config.transcriptEnabled ? createTranscript({ dir: dataDir, limit, beforeArchive: durableMemory?.beforeArchive, log }) : undefined;
    const backfillMemory = durableMemory && (() => durableMemory.backfill(transcript?.readArchive));
    await transcript?.load().catch(() => { throw new SetupError("The conversation transcript folder could not be opened."); });
    const captureRecentMemory = durableMemory && transcript && (() => durableMemory.captureRecentMemory(transcript.readRecentOwnerTurns));
    const readRecentMemoryPending = durableMemory && transcript && (limit => transcript.readRecentOwnerTurns(durableMemory.readRecentThrough(), limit));
    const autonomy = config.autonomyEnabled ? createAutonomy({
      mcp, memoryPort, vault, complete, durableStore, backfillMemory, zone, playbooks: filterAvailablePlaybooks(prompts.playbooks ?? {}, name => hub.has?.(name) ?? false), log, seeds: { user: seedUser(ownerContext) },
      recordDiagnostic: recordFailure,
      captureRecentMemory, readRecentMemoryPending, recentMemorySignal: abort.signal,
      skills: async () => (await skillCatalog()).filter(skill => !skill.manual),
      conversation: transcript ? () => transcript.status() : undefined, judge,
      dataDir, defaultProvider: descriptor.id, usualModel: model, modelCatalogs: configuredModels.catalogs,
    }) : undefined;
    if (autonomy) await autonomy.start();
    const transcribe = config.voiceTranscribes && keys.openrouter ? createTranscriber({ key: keys.openrouter, model: config.voiceModel,
      onUsage: usage => ledger.record({ kind: "voice", model: config.voiceModel, usage }) }) : undefined;
    const media = messages && config.mediaEnabled && mode === "run" ? createMedia({ owner, log, transcribe }) : undefined;
    const assistant = createAssistant({ mcp: hub, statePath: path, durableStore, forgetDurableMemory: durableMemory?.forget, ownerContext, complete, defaultProvider: descriptor.id, cloud, sites, images, files, credentials, agents, tailscale, autonomy, transcript, judge, ledger, accountUsage: createAccountUsageReader({ providerId: descriptor.id, key: keys[descriptor.id] }), zone, log, recordFailure,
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
    const connectGmail = mcp.connected ? () => startGmailConnection(scraperKey) : undefined;
    const webMedia = { photo: config.mediaEnabled, voice: config.voiceEnabled && Boolean(transcribe) };
    let queuedInbox;
    if (config.web) {
      try {
        webStore = openWebStore(dataDir);
        if (state.webInbox && state.webInbox.id !== webStore.id) {
          throw new SetupError("The web database does not match this worker state. Restore the web database for this installation.");
        }
        queuedInbox = {
          ...webStore, scrub: credentials.scrub, prepare: prepareWebMedia(transcribe),
          assistant: createAssistant({ complete, mcp, statePath: path, ownerContext, defaultProvider: descriptor.id,
            zone, log, recordFailure, toolAllowed: webToolAllowed, channelInstructions: webChatInstructions }),
        };
      } catch (error) {
        const message = error instanceof SetupError ? error.message : "The web database could not be opened.";
        if (!messages) throw new SetupError(message);
        webStore?.close();
        webStore = undefined;
        log(`Web app disabled. ${message}`);
      }
    }
    const workerOptions = {
      store, assistant, log, recordFailure, zone, publishSite: cloud?.publish, autonomy, agents, queuedInbox,
      initialOwnerSettlement: { cursor: state.cursor, settledOwnerRows: state.settledOwnerRows },
      transcript, checkpoint: (plan, extra) => during("compaction", () => writeCheckpoint({ complete, plan, judge, ...extra })), judge,
      captureOwnerTurn: transcript ? durableMemory?.captureOwnerTurn : undefined,
      summarize: plan => during("compaction", () => summarizeCheckpoint(complete, plan)),
      connectGmail,
      countGmail: mcp.connected ? async () => {
        const { connections, omittedConnections } = await gmailConnectionInventory(scraperKey);
        return { count: connections.length, omittedConnections };
      } : undefined,
    };
    const worker = messages ? createMessagesWorker({
      ...workerOptions, send: messages.send, react: config.tapbacksEnabled ? messages.react : undefined,
      presence: config.presence ? createPresence({ owner, level: config.presence, log, recordFailure }) : undefined,
    }) : createWorker({
      ...workerOptions,
      transport: { label: "Web inbox", send: ({ text, attachment }) => webStore.sendNotice(attachment?.markdown || text) },
    });
    if (webStore) {
      try {
        webChannel = await startWebChannel({ config: config.web, store: webStore, worker, signal: abort.signal, log, connectGmail, media: webMedia });
        log("iPhone AI Agent web app is ready on its loopback port.");
      } catch (error) {
        if (!messages) throw new SetupError(error.message);
        webStore.close();
        webStore = undefined;
        log(`Web app disabled. ${error.message}`);
      }
    }
    if (abort.signal.aborted) {
      await worker.shutdown({ timeoutMs: shutdownTimeoutMs, waitFor: [webChannel?.stop()].filter(Boolean) });
      return;
    }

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
    const stopWithFailure = message => {
      if (!process.exitCode) log(message);
      process.exitCode = 1;
      stop();
    };
    let intake;
    let watching;
    if (messages) {
      log("iPhone AI Agent is watching for owner iMessages.");
      const voice = config.voiceEnabled ? createVoiceMessages({ log, transcribe, missingOpenRouterKey: config.voiceTranscribes && !keys.openrouter }) : undefined;
      intake = createMessagesIntake({
        cursor: state.cursor,
        signal: abort.signal,
        baseline: worker.baseline,
        route: watchEvent => ownerRoute(watchEvent, { owner, directAfter, voice, media, signal: abort.signal }),
        verifyChat: messages.verifyChat,
        admit: ({ rowId, text, chatId }) => worker.arrive(rowId, text, { chatId }),
        wakeTimers() {
          timer.wake();
          selfTimer?.wake();
        },
        fail: message => { recordFailure("watcher_failed"); stopWithFailure(message); },
      });
      watching = messages.watch(state.cursor, intake.receiveWatchEvent, abort.signal,
        () => log("Messages watcher skipped a malformed frame.")).then(stop, () => {
        if (!abort.signal.aborted) {
          recordFailure("watcher_failed");
          stopWithFailure("Messages watcher stopped unexpectedly.");
        }
      });
    }
    const draining = new Promise(resolve => {
      stopService = () => {
        const timerStops = Promise.all([timer?.stop(), selfTimer?.stop(), diagnosticsTimer?.stop()]);
        const waitFor = [watching, timerStops, intake?.settled(), webChannel?.stop()].filter(Boolean);
        resolve(worker.shutdown({ timeoutMs: shutdownTimeoutMs, waitFor }));
      };
    });
    const outcome = await draining;
    if (outcome.disposition === "timeout") {
      effects.abort();
      process.exitCode = 1;
      const [messageCleanup, cloudCleanup] = await Promise.allSettled([messages?.settleChildren(), cloud?.settleChildren()]);
      if (messageCleanup.status === "rejected") log("Messages subprocess cleanup could not be confirmed.");
      if (cloudCleanup.status === "rejected") log("Cloud subprocess cleanup could not be confirmed.");
      await new Promise(resolve => log(`${messages ? "Messages" : "Web worker"} shutdown timed out. Worker work remains unresolved.`, resolve));
      process.exit(1);
    }
    if (outcome.disposition === "failed") {
      stopWithFailure(`${messages ? "Messages worker" : "Web worker"} shutdown could not confirm completion.`);
    }
    if (!process.exitCode) log(messages ? "Messages watcher stopped on request." : "Web worker stopped on request.");
  } finally {
    stop();
    await webChannel?.stop();
    webStore?.close();
    try {
      await replicated?.flushNow();
    } finally {
      replicated?.stop();
      await durableMemory?.close();
      notesDatabase?.close();
      await journal?.drain();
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
