import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { checkedSources } from "../autonomy/checked-sources.mjs";

export function startTurnCheckIns({ asked, write, send, track, current, progressAfterMs }) {
  const controller = new AbortController();
  const started = [];
  const checked = [];
  let first;
  let progress;
  let progressTimer;
  let openingSuppressed = false;
  let openingAt;

  const draft = (phase) => track(Promise.resolve().then(() => write({
    asked, phase, started: checkedSources(started), checked: checkedSources(checked), signal: controller.signal,
  })).catch(() => undefined));
  const canSend = () => !controller.signal.aborted && current();
  const valid = text => typeof text === "string" && text.trim().length > 0 &&
    text.length <= 160 && !/[\r\n]/u.test(text) && !/^(?:["']?(?:null|undefined)["']?)$/iu.test(text.trim()) &&
    durableTextIsSafe(text);

  async function followUp() {
    if (!canSend() || !checkedSources(started).length) return;
    const text = await draft("progress");
    if (canSend() && valid(text)) progress = track(send(text, "progress"));
  }

  function scheduleProgress() {
    if (!canSend() || !write || progressTimer || openingAt === undefined || !checkedSources(started).length) return;
    const wait = Math.max(Math.min(progressAfterMs, 8000), progressAfterMs - (performance.now() - openingAt));
    progressTimer = setTimeout(() => { void followUp(); }, wait);
    progressTimer.unref?.();
  }

  function acceptedOpening() {
    openingAt ??= performance.now();
    scheduleProgress();
  }

  function acknowledge(text) {
    if (first || openingSuppressed || !canSend() || !valid(text)) return false;
    first = track(Promise.resolve().then(() => canSend() ? send(text, "opening") : undefined).then(outcome => {
      if (outcome === "accepted") acceptedOpening();
    }));
    return true;
  }

  return {
    get acknowledged() { return Boolean(first); },
    begin() {
      if (!write || !durableTextIsSafe(asked)) return;
      void draft("opening").then(acknowledge);
    },
    acknowledge,
    suppressOpening: () => { openingSuppressed = true; },
    acceptedReaction: acceptedOpening,
    onProgress(names) {
      started.push(...names);
      scheduleProgress();
    },
    onChecked: names => checked.push(...names),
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
