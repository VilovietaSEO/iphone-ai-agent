import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { containsCardDetails, linkWalletUrl } from "../permission/link-wallet-help.mjs";

const helper = fileURLToPath(new URL("../bin/owner-credentials.py", import.meta.url));
const candidate = /\b(?:save|store|remember|set|replace|update|add|send|forward|share|email|post)\b[^\r\n]{0,100}\b(?:credentials?|api[ -]?keys?|tokens?|passwords?|secrets?)\b/i;
const knownSecret = /\b(?:sk-(?:or-v1-|ant-|xf-v1-|proj-)|VENICE_INFERENCE_KEY_|gh[pousr]_|github_pat_|xox[baprs]-)[A-Za-z0-9_-]{16,}/;
const entry = /^(?:please )?(save|store|replace|update) (?:my )?(?:credential|api key|token|password) ([A-Z][A-Z0-9_]{1,63})[ \t]*(?:\r?\n|:[ \t]*|[ \t]*=[ \t]*)([^\s\u0000-\u001f\u007f]{1,4000})[ \t]*$/iu;

export function credentialEntry(text) {
  if (typeof text !== "string") return null;
  const body = text.trim();
  if (containsCardDetails(body)) return { paymentDetails: true };
  const match = entry.exec(body);
  if (match && !match[3].includes("://")) {
    return { name: match[2].toUpperCase(), value: match[3], replace: /^(?:replace|update)$/i.test(match[1]) };
  }
  if (knownSecret.test(body) || candidate.test(body) && (/[\n:=]/.test(body) || /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/.test(body))) {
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

export function createCredentialIntake({ path, saved, write = writeIncomingCredential }) {
  return async command => {
    if (command.paymentDetails) return `I kept the card details out of my working history. You can add or update your card directly in Link.\n\n${linkWalletUrl}`;
    if (command.rejected) return "I kept this credential request out of my history. To save locally, text “Save credential NAME” on one line and the value on the next. Send only those two lines. I decline requests that mix saving a credential with another action.";
    try {
      if (await write(command, path)) {
        saved?.(command.name, command.value);
        return "############ Success";
      }
    } catch { /* The receipt cannot contain tool errors or secret values. */ }
    return "############ Could not confirm the save. Check the credential name or owner store before retrying.";
  };
}
