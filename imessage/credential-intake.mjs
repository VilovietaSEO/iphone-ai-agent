import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { containsCardDetails, linkWalletUrl } from "../permission/link-wallet-help.mjs";

const helper = fileURLToPath(new URL("../bin/owner-credentials.py", import.meta.url));
const candidate = /\b(?:save|store|remember|set|replace|update|add|send|forward|share|email|post)\b[^\r\n]{0,100}\b(?:credentials?|api[ -]?keys?|tokens?|passwords?|secrets?)\b/i;
const knownSecret = /\b(?:sk-(?:or-v1-|ant-|xf-v1-|proj-)|VENICE_INFERENCE_KEY_|gh[pousr]_|github_pat_|xox[baprs]-)[A-Za-z0-9_-]{16,}/;
const credentialLabel = String.raw`(?:[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+|(?:[\w][\w-]*[ \t]+){0,8}(?:api[ -]?key|app[ -]?secret|credential|token|password|secret))`;
const saveAction = String.raw`save|store|remember|keep|replace|update`;
const purpose = String.raw`(?:[ \t]+(?:for (?:me|later)|so I (?:don['’]?t|won['’]?t) forget(?: it)?))?`;
const activeSave = new RegExp(String.raw`^(?:(?:can|could|would) you[ \t]+)?(?:please[ \t]+)?(${saveAction})[ \t]+(?:(?:my|the)[ \t]+)?(${credentialLabel})${purpose}$`, "i");
const passiveSave = new RegExp(String.raw`^(?:(?:my|the)[ \t]+)?(${credentialLabel})[ \t]+(?:needs to be|should be|has to be|must be|can be)[ \t]+(saved|stored|remembered|kept|replaced|updated)${purpose}$`, "i");
const valueAfterRequest = /^(.+?)([ \t]*\r?\n[ \t]*|[ \t]*[:=][ \t]*|[.!?][ \t]+|[ \t]+)(?:(?:it(?:['’]s| is)|the value is)[ \t]+)?([^\s\u0000-\u001f\u007f]{1,4000})$/iu;
const passiveCredentialRequest = /\b(?:needs to be|should be|has to be|must be|can be)[ \t]+(?:saved|stored|remembered|kept|replaced|updated)\b/i;
const credentialTopic = /\b(?:credentials?|api[ -]?keys?|tokens?|passwords?|secrets?)\b/i;
const actionInLabel = /\b(?:and|or|but|then|save|store|replace|update|send|forward|share|relay|post|upload|publish|disclose|deliver|use|put|paste|give|show|reveal|export)\b/i;
const directCredentialRequest = /^(?:(?:can|could|would) you[ \t]+)?(?:please[ \t]+)?(?:save|store|remember|keep|replace|update|send|forward|share|email|post|text|upload)\b/i;

const suppliedCredential = new RegExp(String.raw`^(?:here(?:['’]s| is)[ \t]+)?(?:(?:my|the)[ \t]+)?(${credentialLabel})[ \t]*(?:[:=][ \t]*|\r?\n[ \t]*|[ \t]+is[ \t]+)([^\s\u0000-\u001f\u007f]{1,4000})$`, "i");
const knownNames = [
  [/^sk-or-v1-/, "OPENROUTER_API_KEY"], [/^sk-ant-/, "ANTHROPIC_API_KEY"],
  [/^sk-xf-v1-/, "XFIELD_API_KEY"], [/^sk-proj-/, "OPENAI_API_KEY"],
  [/^VENICE_INFERENCE_KEY_/, "VENICE_API_KEY"],
  [/^(?:gh[pousr]_|github_pat_)/, "GITHUB_TOKEN"], [/^xox[baprs]-/, "SLACK_TOKEN"],
];

function nameFromLabel(label) {
  if (actionInLabel.test(label)) return null;
  const name = label.toUpperCase().replace(/[ \t-]+/g, "_");
  return /^[A-Z][A-Z0-9_]{1,63}$/.test(name) ? name : null;
}

function privateValue(value) {
  return !value.includes("://") && !/[`"'“”]/.test(value);
}

export function credentialFollowUp(text) {
  return typeof text === "string" && /^(?:(?:can|could|would) you\s+|(?:go ahead and|yes,?)\s+)?(?:please\s+)?(?:save|store|remember|keep|replace|update)\s+(?:it|that|this|the (?:key|secret|password|credential|token))(?:\s+for (?:me|later))?(?:\s+please)?[.!?]?$/i.test(text.trim());
}

function naturalEntry(body) {
  const parts = valueAfterRequest.exec(body);
  if (!parts) return null;
  const [, request, separator, value] = parts;
  if (!privateValue(value)) return null;
  // With no punctuation or line break, a plain word could be part of the request.
  if (/^[ \t]+$/.test(separator) && /^[A-Za-z]+[.!?]?$/.test(value)) return null;
  const active = activeSave.exec(request);
  const passive = active ? null : passiveSave.exec(request);
  if (!active && !passive) return null;
  const [, action, label] = active ?? [null, passive[2], passive[1]];
  const name = nameFromLabel(label);
  return name ? { name, value, replace: /^(?:replace|update)/i.test(action) } : null;
}

export function credentialEntry(text) {
  if (typeof text !== "string") return null;
  const body = text.trim();
  // A standalone provider key may contain a digit sequence that passes a card checksum.
  const standaloneProviderKey = knownSecret.exec(body)?.[0] === body && knownNames.find(([prefix]) => prefix.test(body));
  if (standaloneProviderKey) return { name: standaloneProviderKey[1], value: body, pending: true };
  if (containsCardDetails(body)) return { paymentDetails: true };
  const natural = naturalEntry(body);
  if (natural) return natural;
  const inlineFollowUp = /[.!?]?[ \t]*(?:\r?\n|[.!?][ \t]+)([^\r\n]+)$/.exec(body);
  const confirm = inlineFollowUp && credentialFollowUp(inlineFollowUp[1]);
  const supplied = confirm ? body.slice(0, inlineFollowUp.index).trim() : body;
  const labeled = suppliedCredential.exec(supplied);
  const name = labeled && nameFromLabel(labeled[1]);
  const value = labeled ? labeled[2] : supplied;
  const known = !labeled && knownSecret.exec(value)?.[0] === value && knownNames.find(([prefix]) => prefix.test(value));
  if ((name || known) && privateValue(value)) {
    return confirm
      ? { name: name || known[1], value, replace: /\b(?:replace|update)\b/i.test(inlineFollowUp[1]) }
      : { name: name || known[1], value, pending: true };
  }
  const possibleValue = /(?:^|[^\w])[A-Za-z0-9_+./=-]{8,4000}(?=$|[^\w])/g;
  const sensitive = credentialTopic.test(body) && [...body.matchAll(possibleValue)].some(([token]) =>
    /[A-Za-z]/.test(token) && /[0-9]/.test(token));
  const asksAboutValue = credentialTopic.test(body) && (directCredentialRequest.test(body) || passiveCredentialRequest.test(body));
  if (sensitive || knownSecret.test(body) || asksAboutValue || candidate.test(body) && (/[\n:=]/.test(body) || /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/.test(body))) {
    return { rejected: true };
  }
  return null;
}

export function writeIncomingCredential({ name, value, replace }, path) {
  return new Promise(resolve => {
    const child = spawn("/usr/bin/python3", [helper, "intake", name, ...(replace ? ["--replace"] : [])], {
      env: { PATH: "/usr/bin:/bin", EA_CREDENTIALS_ENV: path }, stdio: ["pipe", "ignore", "ignore"],
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 8000);
    const finish = code => { clearTimeout(timer); resolve(code === 0); };
    child.once("error", () => finish());
    child.once("close", finish);
    child.stdin.on("error", () => {});
    child.stdin.end(value, "utf8");
  });
}

export function createCredentialIntake({ path, saved, write = writeIncomingCredential, pendingMs = 5 * 60_000 }) {
  // Keep only the latest unsaved candidate in process memory for the verified owner chat.
  let pending;
  let expiry;
  function clearPending() {
    pending = undefined;
    clearTimeout(expiry);
  }
  const intake = async (command, chatId) => {
    if (command?.confirm) {
      if (!pending || pending.chatId !== chatId) return null;
      command = { name: pending.name, value: pending.value, replace: command.replace };
    }
    if (pending?.chatId === chatId) clearPending();
    if (command.paymentDetails) return `I kept the card details out of my working history. You can add or update your card directly in Link.\n\n${linkWalletUrl}`;
    if (command.rejected) return "I couldn’t tell which credential to save or whether you wanted it shared. I kept it out of my working history.";
    if (command.pending) {
      clearPending();
      pending = { name: command.name, value: command.value, chatId };
      expiry = setTimeout(clearPending, pendingMs);
      expiry.unref();
      return "Would you like me to store that securely?";
    }
    try {
      if (await write(command, path)) {
        saved?.(command.name, command.value);
        return "############ Success";
      }
    } catch { /* The receipt cannot contain tool errors or secret values. */ }
    return "############ Could not confirm the save. Check the credential name or owner store before retrying.";
  };
  intake.clear = chatId => {
    if (pending?.chatId === chatId) clearPending();
  };
  return intake;
}
