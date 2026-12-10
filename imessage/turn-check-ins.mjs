import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { checkedSources } from "../autonomy/checked-sources.mjs";
import { replyStyle } from "./reply-style.mjs";

export function startTurnCheckIns({ asked, write, send, react, track, current, progressAfterMs, now = Date.now }) {
  const controller = new AbortController();
  const started = [];
  const checked = [];
  let first;
  let progress;
  let progressTimer;
  let openingSuppressed = false;
  let openingAt;
  let openingText;
  let checkedBeforeOpening = [];
  const delivered = [];
  const record = event => delivered.push({ at: new Date(now()).toISOString(), ...event });

  const draft = (phase) => track(Promise.resolve().then(() => write({
    asked, phase, checked: checkedSources(checked), started: checkedSources(started),
    newlyChecked: newChecks(), openingText, delivered: delivered.slice(), canReact: Boolean(react), signal: controller.signal,
  })).catch(() => undefined));
  const newChecks = () => checkedSources(checked).filter(source => !checkedBeforeOpening.includes(source));
  const canSend = () => !controller.signal.aborted && current();
  const valid = text => typeof text === "string" && text.trim().length > 0 &&
    text.length <= 160 && !/[\r\n]/u.test(text) && !/^(?:["']?(?:null|undefined)["']?)$/iu.test(text.trim()) &&
    durableTextIsSafe(text);

  async function followUp() {
    if (!canSend() || !newChecks().length) return;
    const result = await draft("progress");
    const raw = typeof result === "string" ? result : result?.text;
    const text = typeof raw === "string" ? replyStyle(raw).replace(/^(?:got it|on it|understood|will do|okay)[,.!:\s]+/iu, "").trim() : undefined;
    if (canSend() && valid(text) && text.toLowerCase() !== openingText?.toLowerCase()) {
      progress = track(send(text, "progress").then(outcome => {
        if (outcome === "accepted") record({ kind: "progress", text });
      }));
    }
  }

  function scheduleProgress() {
    if (!canSend() || !write || progressTimer || openingAt === undefined || !newChecks().length) return;
    const wait = Math.max(Math.min(progressAfterMs, 8000), progressAfterMs - (performance.now() - openingAt));
    progressTimer = setTimeout(() => { void followUp(); }, wait);
    progressTimer.unref?.();
  }

  function acceptedOpening(text, reaction) {
    if (openingAt !== undefined) return;
    openingAt ??= performance.now();
    openingText = text;
    checkedBeforeOpening = checkedSources(checked);
    if (reaction) record({ kind: "tapback", reaction });
    else if (text) record({ kind: "opening", text });
    scheduleProgress();
  }

  function acknowledge(result) {
    const raw = typeof result === "string" ? result : result?.text;
    const text = typeof raw === "string" ? replyStyle(raw) : undefined;
    const reaction = typeof result === "object" ? result?.reaction : undefined;
    if (first || openingSuppressed || !canSend() || (!valid(text) && !(reaction && react))) return false;
    first = track((async () => {
      if (reaction && react && canSend()) {
        if (await react(reaction) === true) { acceptedOpening(undefined, reaction); return; }
      }
      if (canSend() && valid(text) && await send(text, "opening") === "accepted") acceptedOpening(text);
    })());
    return true;
  }

  return {
    get acknowledged() { return Boolean(first); },
    begin() {
      if (!canSend() || !write || !durableTextIsSafe(asked)) return;
      void draft("opening").then(acknowledge);
    },
    acknowledge,
    suppressOpening: () => { openingSuppressed = true; },
    acceptedReaction: reaction => acceptedOpening(undefined, reaction),
    delivered: () => delivered.slice(),
    async skillsLoaded(names, revisions, announced) {
      if (controller.signal.aborted || !names.length) return;
      const fresh = names.filter(name => !announced.has(name) || announced.get(name) !== revisions?.get(name));
      if (!fresh.length) return;
      for (const name of fresh) announced.set(name, revisions?.get(name));
      const text = `${fresh.join(", ")} loaded`;
      await send(text, "skills");
    },
    onProgress(names) {
      started.push(...names);
      scheduleProgress();
    },
    onChecked(names) {
      checked.push(...names);
      scheduleProgress();
    },
    close() {
      controller.abort();
      clearTimeout(progressTimer);
    },
    async settled() {
      await first;
      await progress;
    },
  };
}
