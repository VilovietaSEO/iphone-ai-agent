import { composeContext, contextLimits, judgments } from "./create-judge.mjs";

const toolName = "report_choice";

export function createChoiceJudge({ complete, threshold = 0.7, log = () => {} }) {
  let failures = 0;
  let total = contextLimits.total;
  const cautiousDefault = () => {
    if (++failures === 1 || failures % 20 === 0) log("The decision model did not give a valid answer; using the cautious default.");
    return null;
  };

  return async function judge(kind, focus, { background = "", timeoutMs = 8000 } = {}) {
    if (typeof kind !== "string" || !Object.hasOwn(judgments, kind)) return null;
    const { instructions, choices, heading } = judgments[kind];
    const tools = [{ type: "function", function: {
      name: toolName,
      description: "Report the closest choice and your confidence. Use low confidence if the evidence does not settle the choice.",
      parameters: { type: "object", properties: {
        choice: { type: "string", enum: Object.keys(choices) },
        confidence: { type: "number", minimum: 0, maximum: 1 },
      }, required: ["choice", "confidence"], additionalProperties: false },
    } }];
    const signal = AbortSignal.timeout(timeoutMs);
    const ask = context => complete([
      { role: "system", content: `${instructions}\n\n${Object.entries(choices).map(([id, meaning]) => `${id}: ${meaning}`).join("\n")}` },
      { role: "user", content: context },
    ], tools, { signal, maxTokens: 600, toolChoice: { type: "function", function: { name: toolName } } });

    try {
      const context = composeContext(focus, background, total, heading);
      let result;
      try {
        result = await ask(context);
      } catch (error) {
        if (![400, 413, 422].includes(error?.status) || context.length <= contextLimits.compact) throw error;
        total = contextLimits.compact;
        log(`The decision model refused ${context.length} characters of context; using ${total} from now on.`);
        result = await ask(composeContext(focus, background, total, heading));
      }
      const calls = result?.tool_calls;
      const call = calls?.[0];
      if (!Array.isArray(calls) || calls.length !== 1 || call?.type !== "function" || call.function?.name !== toolName ||
          typeof call.function.arguments !== "string") return cautiousDefault();
      const answer = JSON.parse(call.function.arguments);
      if (!answer || typeof answer.choice !== "string" || !Object.hasOwn(choices, answer.choice) ||
          !Number.isFinite(answer.confidence) || answer.confidence < threshold || answer.confidence > 1 ||
          Object.keys(answer).length !== 2) return cautiousDefault();
      failures = 0;
      return answer.choice;
    } catch {
      return cautiousDefault();
    }
  };
}
