import { z } from "zod";
import { recentTalk } from "./create-judge.mjs";

export const goAheadKind = "go_ahead";
export const goAheadVerdict = Object.freeze({ go: "go", askFirst: "ask_first" });
export const noStandingRules = Object.freeze({ allow: [], ask: [], learned: [] });

export const standingRules = ({ allow = [], ask = [], learned = [] } = {}) => {
  const part = (title, lines) => (lines.length ? `\n${title}\n${lines.map(line => `- ${line}`).join("\n")}` : "");
  const ownerRules = part("Go ahead without asking:", allow) + part("Always ask first:", ask);
  return (ownerRules ? "\n\nStanding rules Alex gave earlier, saved in his words:" + ownerRules : "") +
    (learned.length ? "\n\nWhat the assistant has learned he does not mind, in its own notes:" + part("", learned).replace(/^\n\n/, "\n") : "");
};

export const conversationSoFar = (messages, history) => recentTalk(Array.isArray(messages) && messages.length
  ? messages.reduce((pairs, message) => {
    if (message?.role === "user" || !pairs.length) pairs.push({});
    if (typeof message?.content === "string") pairs.at(-1)[message.role === "user" ? "user" : "assistant"] = message.content;
    return pairs;
  }, []) : history, 60_000);

const canonicalJson = value => (Array.isArray(value) ? `[${value.map(canonicalJson).join(",")}]` : value && typeof value === "object"
  ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}` : JSON.stringify(value) ?? "null");
const changeKey = (toolName, toolArguments) => `${toolName}\n${canonicalJson(toolArguments)}`;
const flattened = value => String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();

const secondLookSchema = z.strictObject({
  tool: z.string().trim().min(1).max(120).describe("The name of the tool that was held."),
  arguments: z.record(z.string(), z.unknown()).describe("The exact arguments you gave it."),
  why: z.string().trim().min(10).max(600).describe("Why Alex would want this done without being asked: what he said, set up or always does that it follows from."),
  hisWords: z.string().trim().min(8).max(300).optional().describe("When something he said earlier covers it, his exact words. Find them with conversation_search if they are out of view."),
});

export function createGoAhead({ judge, rules = () => noStandingRules, conversation = () => "", ownerTextsInView = () => [], ownerSaid, onCleared = () => {}, log = () => {} }) {
  const heldChanges = new Map();
  const clearedChanges = new Set();
  const secondLooksUsed = new Set();
  const decide = async focus => Boolean(judge) && await judge(goAheadKind, focus, { background: conversation() }) === goAheadVerdict.go;

  const secondLook = { name: "second_look", schema: secondLookSchema,
    description: "Use this when the runtime held something and you are confident Alex would not want to be asked about it. Being held is a first judgment, not a verdict: think about whether it really needs his say, and if it does not, say why here. A second decision weighs your case, and a quote of his own words is checked against the saved conversation. If it clears, call the held tool again with the same arguments. If it does not, tell him in one line and carry on.",
    run: async ({ tool: toolName, arguments: toolArguments, why, hisWords }) => {
      const heldKey = changeKey(toolName, toolArguments);
      const heldFocus = heldChanges.get(heldKey);
      if (!heldFocus) return { error: "Nothing with that tool and those exact arguments is being held. Call the tool itself first." };
      if (secondLooksUsed.has(heldKey)) return { cleared: false, note: "That change already had its second look. Tell him what you would do and carry on." };
      secondLooksUsed.add(heldKey);
      let quotedWords = "";
      if (hisWords) {
        const wantedQuote = flattened(hisWords);
        const quoteInView = ownerTextsInView().some(ownerText => flattened(ownerText).includes(wantedQuote));
        const savedQuote = quoteInView ? {} : await Promise.resolve(ownerSaid?.(hisWords)).catch(() => null);
        quotedWords = savedQuote ? `\n\nSomething Alex said${savedQuote.at ? ` on ${savedQuote.at.slice(0, 10)}` : ""}, checked against the saved conversation and confirmed as his own text:\n“${hisWords}”`
          : "\n\nThe assistant also quoted words it says are his. They were not found in the saved conversation, so give them no weight.";
      }
      const clearedOnSecondLook = await decide(`${heldFocus}\n\nThis was held once and the assistant is asking for a second look. Its own case for going ahead, which is its reasoning and not his words:\n${why}${quotedWords}`);
      if (!clearedOnSecondLook) {
        log(`A held change stayed held after a second look: ${toolName}.`);
        return { cleared: false, note: "Still held after a second look. Tell him in one line what you would do, and carry on with everything else." };
      }
      clearedChanges.add(heldKey);
      log(`A held change was cleared on a second look: ${toolName}.`);
      onCleared(toolName);
      return { cleared: true, next: "Call the tool again now with the same arguments." };
    } };

  return {
    judged: Boolean(judge),
    secondLookTool: judge ? secondLook : null,
    secondLookHint: judge ? " If you are confident he would not mind, make your case with second_look." : "",
    wasCleared: (toolName, toolArguments) => clearedChanges.has(changeKey(toolName, toolArguments)),
    async mayGoAhead({ toolName, toolArguments, situation, changeDescription, changeLabel }) {
      const focus = `${situation}${standingRules(rules())}\n\n${changeLabel}:\n${changeDescription}`;
      const go = await decide(focus);
      if (!go && judge) {
        heldChanges.set(changeKey(toolName, toolArguments), focus);
        log(`A change was held for the owner's say: ${toolName}.`);
      }
      return go;
    },
  };
}
