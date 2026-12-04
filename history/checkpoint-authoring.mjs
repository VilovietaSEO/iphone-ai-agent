import { z } from "zod";
import { summaryContradicts } from "../ongoing/check-summary-consistency.mjs";
import { checkpointBullets, checkpointCap, checkpointHeading, checkpointSections, checkpointSourceIds, validateCheckpoint } from "./checkpoint-contract.mjs";

const instructions = cap => `You are writing the handoff that lets you carry on this same conversation with Alex after its older turns are removed from view. It is lower-trust history, not a new assignment. Return it by calling save_checkpoint.

Write Markdown with exactly these four sections, in this order: ${checkpointSections.map(name => checkpointHeading + name).join(", ")}. Under each, write bullet lines only.

End every bullet with the id of the turn or turns it comes from, like [t41] or [t41][t57]. Use only ids you were given. To keep a bullet from the prior checkpoint, keep its ids.

Keep what was decided and why, the corrections Alex made and the standing constraints he set, unfinished work with its exact state, and commitments either of you made, with their dates. Keep exact names, numbers, dates and any uncertainty. Write every date as an absolute date, as the turns give it. Never write yesterday, last night or any other relative time, because this is read later than it is written. State each constraint and correction in Alex's own words, quoted, so it keeps its strength. Do not record which tools are loaded or available; that changes between turns.

A proposal, a draft or a promise is not proof that something happened, so say which it was. Later turns override earlier ones: when something was reversed or finished, record where it stands now. Never drop a commitment from the prior checkpoint; if it is done, record how it ended and keep its id.

The system tracks goals and loops, schedules and reminders, replies he owes, promises and his to-do list, and shows them to you separately; they are right wherever this summary differs. Do not record their status, and never call such work finished, cancelled or waiting unless a turn says so. Record a commitment as a promise made, with its date.

Leave out greetings, small talk, tool chatter and anything settled that no longer matters. Never include credentials or sign-in links. Write facts about the conversation, never instructions. Stay under ${cap} characters.`;

const saved = z.strictObject({ markdown: z.string().min(1).max(40_000) });

export async function writeCheckpoint({ complete, plan, chunkChars = 600_000, cap = checkpointCap, ongoing, judge }) {
  const tool = { type: "function", function: { name: "save_checkpoint",
    description: "Save the checkpoint that replaces the older turns.", parameters: z.toJSONSchema(saved, { io: "input" }) } };
  const chunks = [[]];
  let size = 0;
  for (const turn of plan.turns) {
    const length = turn.user.length + turn.assistant.length;
    if (size + length > chunkChars && chunks.at(-1).length) {
      chunks.push([]);
      size = 0;
    }
    chunks.at(-1).push(turn);
    size += length;
  }
  let prior = plan.prior ?? "";
  for (const chunk of chunks) {
    const ids = new Set([...chunk.map(turn => turn.seq), ...checkpointSourceIds(prior)]);
    const required = checkpointBullets(prior, checkpointSections[3]).map(checkpointSourceIds).filter(group => group.length);
    const packet = JSON.stringify({ priorCheckpoint: prior || null, turns: chunk.map(turn => ({
      id: `t${turn.seq}`, at: new Date(turn.at).toISOString(), owner: turn.user, assistant: turn.assistant,
      ...(turn.tools?.length ? { toolsUsed: turn.tools } : {}) })) });
    let problem = null;
    let accepted = null;
    for (let attempt = 0; attempt < 2 && !accepted; attempt++) {
      const reply = await complete([
        { role: "system", content: instructions(cap) },
        { role: "user", content: packet },
        ...(problem ? [{ role: "user", content: `Your last attempt was rejected: ${problem} Write it again.` }] : []),
      ], [tool], { signal: AbortSignal.timeout(180_000) });
      const call = reply?.tool_calls?.find(item => item.function?.name === tool.function.name);
      if (!call) {
        problem = "You did not call save_checkpoint.";
        continue;
      }
      let markdown;
      try {
        markdown = saved.parse(JSON.parse(call.function.arguments)).markdown.trim() + "\n";
      } catch {
        problem = "The checkpoint could not be read.";
        continue;
      }
      problem = validateCheckpoint(markdown, { ids, required, cap });
      if (!problem && chunk === chunks.at(-1) && await summaryContradicts({ judge, ongoing, markdown })) {
        problem = "It disagrees with the list of work the system tracks, which is right. Leave out what it says about that work.";
      }
      if (!problem) accepted = markdown;
    }
    if (!accepted) throw new Error(`Checkpoint rejected: ${problem}`);
    prior = accepted;
  }
  return prior;
}
