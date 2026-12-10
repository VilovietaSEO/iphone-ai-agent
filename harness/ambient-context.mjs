import { credentialFree } from "../packets/check-packet-usable.mjs";

const action = /\b(?:run|execute|calculate|compute|inspect|look|see|show|get|read|open|launch|navigate|visit|click|type|press|capture|take|list|find|check|start|switch|install|import|update|approve|revoke|save|query|compare|analy[sz]e|process)\b/i;
const code = /\b(?:run_code|python|javascript|typescript|sandbox|write (?:some |a )?code|run (?:some |the |this )?code|write (?:and run |a )?script|run [^.?!\n]{0,35}(?:script|skill))\b/i;
const desktop = /\b(?:desktop|mac mini|this mac|foreground|open windows?|application windows?|native apps?|control apps?|computer_use|safari|chrome|chromium|opera(?: gx)?|firefox|edge|browser|screenshot|screen capture|text field|keyboard|mouse|active tab|(?:tab|window) [^.?!\n]{0,25}active)\b/i;
const files = /\b(?:file workspace|life workspace|life inbox|queue\.md|local (?:files?|notes?)|my (?:files?|notes?))\b|~\/life\b/i;
const queue = /\b(?:life (?:inbox|queue)|queue\.md|review (?:the )?(?:life )?queue)\b/i;
const skills = /\b(?:install|import|update|replace|stage)\b[^.!?\n]{0,100}\b(?:skill|package|zip)\b|\b(?:skill|package)\b[^.!?\n]{0,100}\b(?:install|import|update|replace|zip)\b/i;
const repo = /\b(?:git|github|repository|repo|branch|commit|checkout|worktree)\b/i;
const agenda = /\b(?:today(?:'s)? (?:agenda|calendar|meetings?)|my (?:agenda|calendar|schedule)|my (?:next|upcoming) (?:meeting|event)|what.+(?:booked|scheduled|calendar))\b/i;
const clipboard = /\b(?:read|look at|use|inspect|paste|check|summari[sz]e|what(?:'s| is) (?:on|in)|grab|copy from)\b[^.!?\n]{0,100}\b(?:my |the |mac(?:'s)? )?clipboard\b/i;
const network = /\b(?:fetch|download|request|visit|read)\b[^.!?\n]{0,100}\b(?:https?|url|webpage|web page|public page|website)\b|\bpublic (?:web|browser)\b/i;
const publicTarget = /https?:\/\/[^\s<>]+|\b(?:https?|public (?:url|page|web(?:site| ?page))|web(?:site| ?page)|(?:this|that|the) (?:url|link))\b/i;
const publicRequest = /^(?:(?:can|could|would|will) you\s+|i (?:need|want) you to\s+|please\s+)*(?:fetch|download|get|retrieve|read|visit|open|request|look (?:at|up)|check|inspect|pull|summari[sz]e|tell me|show me)\b/i;
const publicQuestion = /^(?:what(?:'s| is) (?:at|on|the title (?:of|at))|does (?:the|this|that) (?:page|link))\b/i;
const desktopRequest = /^(?:(?:can|could|would|will) you\s+|i (?:need|want) you to\s+|please\s+)*(?:use|launch|navigate|click|type|press|capture|take|list|find|start|switch|bring|see)\b/i;
const desktopQuestion = /^(?:(?:which|what) (?:installed |open |active )?(?:apps?|browsers?|windows?|tabs?)\b|(?:is|are) [^.?!\n]{0,100}\b(?:installed|running|in (?:front|focus)|open)\b)/i;
const outside = /\b(?:remote sandbox|e2b|isolated browser|remote backend|run remotely)\b/i;
const database = /\b(?:sqlite|database v2|local database)\b/i;
const artifact = /\b(?:local artifact|artifact (?:id|reference)|run (?:receipt|result)|saved code result)\b/i;
const connection = /\b(?:gmail|slack|crm|calendar|inbox|email)\b/i;
const beginsAsExplanation = /^(?:please\s+)?(?:how (?:do|does|can|should|would)\b|why\b|explain\b|what (?:is|are)\b)/i;

const desktopIntent = text => desktop.test(text) &&
  (publicRequest.test(text) || desktopRequest.test(text) || desktopQuestion.test(text));

export function selectHarnessCapabilities(text) {
  const input = typeof text === "string" ? text.slice(0, 4000).trim() : "";
  const publicRead = publicTarget.test(input) && (publicRequest.test(input) || publicQuestion.test(input));
  const desktopAction = desktopIntent(input) || input.split(/[.!?](?=\s|$)|[\r\n]+/u)
    .some(sentence => desktopIntent(sentence.trim()));
  if (!input || beginsAsExplanation.test(input) && !publicRead && !desktopAction && !clipboard.test(input) && !agenda.test(input)) return [];
  const scopes = [];
  if (code.test(input)) scopes.push("code");
  if (desktopAction) scopes.push("computer");
  if (files.test(input) && action.test(input)) scopes.push("files");
  if (queue.test(input) && action.test(input)) scopes.push("life");
  if (skills.test(input)) scopes.push("skills");
  if (repo.test(input) && action.test(input) && !/\b(?:search github|find (?:a |some )?(?:github )?(?:repo|repository))\b/i.test(input)) scopes.push("git");
  if (clipboard.test(input) && !/\b(?:don['’]t|do not|never)\s+(?:read|use|access|check|look at)\b/i.test(input)) scopes.push("clipboard");
  if (publicRead || network.test(input) && (scopes.length || outside.test(input))) scopes.push("http");
  if (database.test(input) && action.test(input)) scopes.push("sqlite");
  if (artifact.test(input) && action.test(input)) scopes.push("artifact");
  if (connection.test(input) && (scopes.includes("code") || /\bconnected tools?\b/i.test(input))) scopes.push("connected");
  if (outside.test(input) && !scopes.includes("computer") && !scopes.includes("clipboard")) scopes.push("remote");
  return scopes;
}

export function createHarnessAmbientContext({ readAgenda, readRepo, scrub = value => value, zone = "UTC", now = Date.now } = {}) {
  const safe = value => typeof value === "string" && credentialFree(value) && scrub(value) === value;
  const localDay = at => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  return {
    scopes: selectHarnessCapabilities,
    discover(query, ownerText) {
      if (typeof query !== "string") return [];
      const terms = query.trim().toLowerCase();
      const named = terms === "select:run_code" || terms === "run_code";
      const namedHttp = terms.replace(/^select:/u, "").split(",").some(name => name.trim() === "http.get");
      const suggested = named ? ["code"] : namedHttp ? ["http"] : selectHarnessCapabilities("Read " + terms.replace(/^(?:select:)/u, ""));
      const direct = selectHarnessCapabilities(ownerText);
      const relevant = suggested.filter(scope => scope !== "clipboard" || direct.includes(scope));
      return relevant.length ? [...new Set([...relevant, ...direct])] : [];
    },
    async read(text, { scopes = selectHarnessCapabilities(text), signal } = {}) {
      const result = {};
      if (signal?.aborted) return result;
      if (typeof readAgenda === "function" && agenda.test(text)) {
        const projection = await Promise.resolve().then(readAgenda).catch(() => null);
        if (projection && !signal?.aborted) {
          const today = localDay(now());
          result.agenda = {
            asOf: new Date(projection.fetchedAt).toISOString(),
            events: projection.events.filter(event => safe(event.title) && (event.allDay ? event.start === today
              : Number.isFinite(Date.parse(event.start)) && localDay(Date.parse(event.start)) === today))
              .slice(0, 8).map(({ title, start, end, allDay }) => ({ title: title.slice(0, 120), start, end, ...(allDay ? { allDay } : {}) })),
            guidance: "A recent local view for orientation. Use the owning calendar source for a fresh answer about what is scheduled.",
          };
        }
      }
      if (typeof readRepo === "function" && scopes.includes("git") && !signal?.aborted) {
        const found = await Promise.resolve().then(() => readRepo({ signal })).catch(() => null);
        if (found && safe(found.repository) && (found.branch === null || safe(found.branch))) result.checkout = found;
      }
      return result;
    },
  };
}
