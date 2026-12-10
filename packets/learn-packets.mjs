import { oneTimeLocationUse } from "../privacy/location-use.mjs";
import { z } from "zod";
import { buildSkillToolMessages } from "./build-skill-tool-messages.mjs";
import { keepSupportedItems } from "./keep-supported-items.mjs";
import { learnedItemsSchema } from "./learned-items-schema.mjs";
import { loadPacketSkill } from "./load-packet-skill.mjs";
import { contextPacketSpecs, packetNames } from "./packet-registry.mjs";

export const learningInstructions = `You maintain one context packet about Alex. Read the completed exchanges and call save_learned. Each item needs quote: Alex's exact words from one of his messages that support it. Write each line as one plain sentence with names and dates. Prefer action replace, with match set to the existing line, over adding a competing line. Skip one-off tasks, transient questions, anything only the assistant said, quoted third parties, pasted documents, hypotheticals, credentials and inferred traits. ${oneTimeLocationUse}`;

const maxItems = 8;
const timeoutMs = 40_000;
const idleReviewed = () => packetNames.filter(name => contextPacketSpecs[name].review.idle);

const saveLearnedTool = packetName => ({ type: "function", function: { name: "save_learned",
  description: "Return the durable items worth knowing in every future conversation. An empty list is normal.",
  parameters: z.toJSONSchema(packetName === "user" ? learnedItemsSchema : learnedItemsSchema.omit({ interests: true, motions: true }), { io: "input" }) } });

const describeExchange = pair => ({ at: new Date(pair.at ?? 0).toISOString(), owner: pair.user, assistant: pair.assistant.slice(0, 600) });

const describeInterest = ({ id, title, quote, status }) => ({ id, title, quote, status });

export async function learnPackets({ complete, exchanges, packetTexts, interests = [], loadSkillFor = loadPacketSkill, log = () => {} }) {
  const combined = { items: [], interests: [], motions: [], failed: 0 };
  if (!exchanges.length) return combined;
  for (const packetName of idleReviewed()) {
    try {
      const loaded = await loadSkillFor(packetName);
      if (loaded.error) throw new Error("the packet skill could not be loaded");
      const tool = saveLearnedTool(packetName);
      const reply = await complete([
        { role: "system", content: learningInstructions },
        { role: "user", content: `Review the context packet ${contextPacketSpecs[packetName].title}. Load its skill, then call save_learned.` },
        ...buildSkillToolMessages([loaded]),
        { role: "user", content: JSON.stringify({ packet: packetName, existing: packetTexts[packetName] ?? "",
          exchanges: exchanges.map(describeExchange),
          ...(packetName === "user" ? { interests: interests.map(describeInterest) } : {}) }) },
      ], [tool], { signal: AbortSignal.timeout(timeoutMs) });
      const call = reply.tool_calls?.find(item => item.function.name === tool.function.name);
      if (!call) throw new Error("the reply had no save_learned call");
      const parsed = learnedItemsSchema.safeParse(JSON.parse(call.function.arguments));
      if (!parsed.success) throw new Error("the reply did not match the schema");
      const kept = keepSupportedItems({ packetName, parsedReply: parsed.data, exchanges, knownInterestIds: interests.map(({ id }) => id) });
      combined.items.push(...kept.items.slice(0, maxItems - combined.items.length));
      combined.interests.push(...kept.interests);
      combined.motions.push(...kept.motions);
      log(`learning ${packetName}: kept ${kept.items.length}, dropped ${parsed.data.items.length - kept.items.length}`);
    } catch (error) {
      combined.failed += 1;
      log(`learning ${packetName}: skipped (${error?.message ?? "failed"})`);
    }
  }
  return combined;
}
