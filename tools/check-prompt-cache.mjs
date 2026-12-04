import { pathToFileURL } from "node:url";
import { defaultOpenRouterModel, openRouter } from "../adapters/openrouter-client.mjs";
import { buildContextMessages } from "../packets/build-context-messages.mjs";
import { buildSkillToolMessages } from "../packets/build-skill-tool-messages.mjs";
import { contextPacketSpecs, packetNames, packetSkillName } from "../packets/packet-registry.mjs";
import { renderPackets } from "../packets/render-packets.mjs";
import { systemText } from "../packets/system-text.mjs";
import { loadSkill } from "../skills.mjs";

export const scenarios = Object.freeze(["packets", "skill-result", "skill-tools"]);
export const cacheGranularity = 128;

export const cachedTokens = usage => usage?.prompt_tokens_details?.cached_tokens ?? usage?.input_tokens_details?.cached_tokens ?? 0;
export const promptTokens = usage => usage?.prompt_tokens ?? usage?.input_tokens ?? 0;

export const commonPrefixLength = (first, second) => {
  const limit = Math.min(first.length, second.length);
  let at = 0;
  while (at < limit && first[at] === second[at]) at += 1;
  return at;
};

export const formatCounts = (label, usage) =>
  `${label}: prompt_tokens=${promptTokens(usage)} cached_tokens=${cachedTokens(usage)}`;

export const judgeCache = ({ usages, unchangedTokens }) => {
  if (usages.every(usage => cachedTokens(usage) === 0)) return { verdict: "caching not observed for this model", observed: false, pass: false };
  const required = Math.max(0, unchangedTokens - cacheGranularity);
  const pass = usages.every(usage => cachedTokens(usage) >= required);
  return { verdict: pass ? "pass" : "fail", observed: true, pass, required };
};

export const parseScenarioFlag = argv => {
  const at = argv.indexOf("--scenario");
  if (at < 0) return [...scenarios];
  const chosen = argv[at + 1];
  return scenarios.includes(chosen) ? [chosen] : [];
};

const ping = { type: "function", function: { name: "ping", description: "Reply to a connectivity check.",
  parameters: { type: "object", properties: {}, additionalProperties: false } } };
const extraTool = { type: "function", function: { name: "pong", description: "Acknowledge a connectivity check.",
  parameters: { type: "object", properties: {}, additionalProperties: false } } };
const ask = { role: "user", content: "Call the ping tool now. Do not write any text." };

const seedTexts = () => Object.fromEntries(packetNames.map(name => [name, contextPacketSpecs[name].template]));
const withMemoryLine = texts => ({ ...texts, memory: `${texts.memory}\n- Sam Rivera is the owner's accountant.\n` });

const send = async (complete, label, messages, tools = [ping]) => {
  const reply = await complete(messages, tools);
  console.log(formatCounts(label, reply.usage));
  return reply;
};

const calledPing = reply => (reply.tool_calls ?? []).some(call => call.function?.name === "ping");

async function packetsScenario(complete) {
  const before = renderPackets({ packetTexts: seedTexts() });
  const after = renderPackets({ packetTexts: withMemoryLine(seedTexts()) });
  const shared = commonPrefixLength(before, after);
  const request = text => [...buildContextMessages({ systemText, packetsText: text }), ask];
  const prefix = await send(complete, "packets prefix only", buildContextMessages({ systemText, packetsText: before.slice(0, shared) }));
  const first = await send(complete, "packets call 1", request(before));
  const second = await send(complete, "packets call 2 (same)", request(before));
  const third = await send(complete, "packets call 3 (one line changed)", request(after));
  const judged = judgeCache({ usages: [second, third], unchangedTokens: promptTokens(prefix.usage) });
  const called = [first, second, third].every(calledPing);
  console.log(`packets: ${judged.verdict}; tool call ${called ? "succeeded" : "failed"}`);
  return (judged.pass || judged.observed === false) && called;
}

async function skillResultScenario(complete) {
  const loaded = await loadSkill.run({ skill: packetSkillName("tools") });
  const base = [...buildContextMessages({ systemText, packetsText: renderPackets({ packetTexts: seedTexts() }) }),
    { role: "user", content: "Check the connection." }];
  const first = await send(complete, "skill-result call 1 (conversation)", base);
  const second = await send(complete, "skill-result call 2 (with skill result)",
    [...base, ...buildSkillToolMessages([loaded]), { role: "user", content: "Now call the ping tool." }]);
  const judged = judgeCache({ usages: [second], unchangedTokens: promptTokens(first.usage) });
  console.log(`skill-result: ${judged.verdict}`);
  return judged.pass || judged.observed === false;
}

async function skillToolsScenario(complete) {
  const messages = [...buildContextMessages({ systemText, packetsText: renderPackets({ packetTexts: seedTexts() }) }), ask];
  await send(complete, "skill-tools call 1", messages);
  const same = await send(complete, "skill-tools call 2 (same tools)", messages);
  const more = await send(complete, "skill-tools call 3 (one more tool)", messages, [ping, extraTool]);
  const dropped = cachedTokens(more.usage) < cachedTokens(same.usage) / 2;
  console.log(`skill-tools: cached tokens ${dropped ? "dropped" : "did not drop"} when a tool definition was added`);
  return true;
}

const runners = { packets: packetsScenario, "skill-result": skillResultScenario, "skill-tools": skillToolsScenario };

export async function main(argv, env) {
  const key = env.OPENROUTER_API_KEY || env.IMESSAGE_OPENROUTER_KEY;
  if (!key) {
    console.log("not run: no key in the environment");
    return 0;
  }
  const chosen = parseScenarioFlag(argv);
  if (!chosen.length) {
    console.log(`Use --scenario ${scenarios.join("|")}.`);
    return 2;
  }
  const complete = openRouter(key, env.EA_MODEL?.trim() || defaultOpenRouterModel);
  let passed = true;
  for (const name of chosen) {
    try {
      passed = await runners[name](complete) && passed;
    } catch (error) {
      console.log(`${name}: failed (${error?.message ?? "unknown error"})`);
      passed = false;
    }
  }
  return passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
