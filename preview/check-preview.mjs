import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readJudgement, viewMessages } from "./ask-about-views.mjs";
import { captureView } from "./capture-view.mjs";
import { problemsFrom } from "./measure-page.mjs";
import { chooseViews } from "./preview-views.mjs";

export function readableAddress(text, { allowLocal = false } = {}) {
  let url;
  try { url = new URL(text); } catch { return null; }
  if (allowLocal && url.protocol === "http:") return url.href;
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.includes(":") ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) || !host.includes(".")) return null;
  return url.href;
}

export async function checkPreview({ address, request, schemes, launch, complete, allowLocal = false, previewOrigin, actions = [], settleMs }) {
  const directory = await mkdtemp(join(tmpdir(), "aa-preview-"));
  let browser;
  try {
    browser = await launch({ profile: join(directory, "profile") });
    const captures = [];
    for (const view of chooseViews(schemes)) captures.push(await captureView(browser, view, address, { allowLocal, previewOrigin, actions, settleMs }));
    const measured = captures.flatMap(({ view, measures }) => problemsFrom(view, measures));
    const unreadable = captures.every(({ measures }) => measures.status >= 400 || measures.status === 0);
    let judgement = null;
    if (!unreadable) {
      try {
        const reply = await complete(viewMessages({ request, captures }), [], { signal: AbortSignal.timeout(90_000) });
        judgement = readJudgement(reply?.content);
      } catch { judgement = null; }
    }
    const looked = judgement !== null;
    const seen = judgement?.problems.map(({ view, what }) => `${view}: ${what}`) ?? [];
    const matches = judgement?.matchesRequest ?? "not checked";
    const interactionsPassed = captures.every(({ interactionChecks }) => interactionChecks.every(check => check.passed));
    const clean = measured.length === 0 && seen.length === 0 && looked && interactionsPassed && (matches === "yes" || matches === "no request given");
    return {
      address,
      checkedViews: captures.map(({ view }) => view.name),
      clean,
      measuredProblems: measured,
      seenProblems: seen,
      ...(actions.length ? { interactionChecks: Object.fromEntries(captures.map(({ view, interactionChecks }) => [view.name, interactionChecks])) } : {}),
      matchesRequest: matches,
      howItReads: judgement?.summary ?? "The screenshots could not be looked at, so the look of the page is unchecked.",
      measures: Object.fromEntries(captures.map(({ view, measures }) => [view.name, { sideScroll: measures.sideScroll, pictures: measures.pictures, smallTargets: measures.smallTargets, pageHeight: Math.round(measures.pageHeight), shownHeight: measures.shownHeight }])),
      next: previewOrigin ? "Report the checks that ran and any failures. The local preview closes after this check."
        : clean ? "Nothing was found at these views. Say which views were checked and that keyboard and touch behavior were not exercised."
        : "Fix what is listed, deploy again and run this check again. Do not call the page done until a run comes back clean or you tell the owner what is left.",
    };
  } finally {
    await browser?.close();
    await rm(directory, { recursive: true, force: true });
  }
}
