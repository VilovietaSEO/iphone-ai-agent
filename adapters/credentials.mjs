import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

export const credentialNamePattern = /^[A-Z][A-Z0-9_]{1,63}$/;
const settingsOnly = ["OPENROUTER_API_KEY", "VENICE_API_KEY", "XFIELD_API_KEY", "MCP_SCRAPER_API_KEY"];
const settingsNote = "The assistant's own model and MCP Scraper keys are read from the settings file at start, so this saved copy does not change them.";
const badName = "A name is 2 to 64 characters: capital letters, digits and underscores, starting with a letter, such as FAL_KEY.";
const badValue = "A value is 8 to 4000 characters.";
const notSaved = "No key or password is saved under that name. See credential_list.";
const unreadable = "The saved keys file on this Mac could not be read, so nothing was changed. Alex can look at credentials.json in the data folder.";
const notKept = "It could not be written to this Mac, so nothing was changed.";
const notForgotten = "It is saved, but the text that carried it could not be removed from the conversation kept on this Mac. Tell Alex.";
const shortestValue = 8;
const longestValue = 4000;

const written = value => JSON.stringify(value).slice(1, -1);
const swap = (text, value, label) => [...new Set([written(value), value])].reduce((shown, form) => shown.split(form).join(label), text);

export function createCredentials({ dataDir, limit = 100, now = Date.now }) {
  const file = dataDir ? join(dataDir, "credentials.json") : null;
  const saved = new Map();
  let opening = null;
  let broken = false;
  let hidden = [];

  const index = () => {
    hidden = [...saved].filter(([, held]) => held.value.length >= shortestValue).map(([name, held]) => [name, held.value]).sort((a, b) => b[1].length - a[1].length);
  };
  async function persist() {
    if (!file) return;
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    await chmod(dataDir, 0o700);
    await writeFile(file + ".tmp", JSON.stringify({ version: 1, credentials: Object.fromEntries(saved) }), { mode: 0o600 });
    await chmod(file + ".tmp", 0o600);
    await rename(file + ".tmp", file);
  }
  const ready = () => {
    opening ??= (async () => {
      if (!file) return;
      let text;
      try { text = await readFile(file, "utf8"); } catch (error) {
        broken = error?.code !== "ENOENT";
        return;
      }
      let stored;
      try { stored = JSON.parse(text); } catch { stored = null; }
      if (!stored || typeof stored.credentials !== "object" || stored.credentials === null) {
        broken = true;
        return;
      }
      for (const [name, held] of Object.entries(stored.credentials).slice(0, limit)) {
        if (!credentialNamePattern.test(name) || typeof held?.value !== "string" || !held.value || held.value.length > longestValue) continue;
        saved.set(name, { value: held.value, savedAt: Number.isFinite(held.savedAt) ? held.savedAt : 0, ...(typeof held.note === "string" && held.note ? { note: held.note.slice(0, 200) } : {}) });
      }
      index();
    })();
    return opening;
  };
  const names = () => [...saved].sort((a, b) => a[0].localeCompare(b[0])).map(([name, held]) => ({ name, saved: new Date(held.savedAt).toISOString(), ...(held.note ? { note: held.note } : {}) }));
  const has = name => saved.has(name);
  const value = name => saved.get(name)?.value;
  const scrub = text => hidden.reduce((shown, [name, secret]) => swap(shown, secret, `[${name}]`), String(text ?? ""));

  async function change(name, next) {
    const before = saved.get(name);
    if (next) saved.set(name, next);
    else saved.delete(name);
    try { await persist(); } catch {
      if (before) saved.set(name, before);
      else saved.delete(name);
      return false;
    }
    index();
    return true;
  }
  async function save(name, secret, note) {
    await ready();
    if (typeof name !== "string" || !credentialNamePattern.test(name)) return { error: badName };
    if (typeof secret !== "string" || secret.length < shortestValue || secret.length > longestValue) return { error: badValue };
    if (broken) return { error: unreadable };
    const replaced = saved.has(name);
    if (!replaced && saved.size >= limit) return { error: `${limit} saved keys is the most. Remove one first.` };
    const about = typeof note === "string" ? note.trim().slice(0, 200) : "";
    if (!await change(name, { value: secret, savedAt: now(), ...(about ? { note: about } : {}) })) return { error: notKept };
    const notes = [replaced ? "This replaced the value that was saved under that name before." : "", settingsOnly.includes(name) ? settingsNote : ""].filter(Boolean);
    return { saved: name, ...(replaced ? { replaced: true } : {}), ...(notes.length ? { note: notes.join(" ") } : {}) };
  }
  async function remove(name) {
    await ready();
    if (broken) return { error: unreadable };
    if (!saved.has(name)) return { error: notSaved };
    return await change(name, null) ? { removed: name } : { error: notKept };
  }

  const named = z.string().regex(credentialNamePattern);
  return {
    ready, names, has, value, save, remove, scrub,
    tools({ run, forget }) {
      const list = { name: "credential_list", schema: z.strictObject({}),
        description: "List the names of the saved keys and passwords, with when each was saved and its note. Values are never returned.",
        run: async () => {
          await ready();
          return { credentials: names() };
        } };
      if (run !== "conversation") return [list];
      return [
        { name: "credential_save",
          schema: z.strictObject({
            name: named.describe("The name to save it under: capital letters, digits and underscores, such as FAL_KEY or STRIPE_ACME_KEY. A program that reads a key from its environment needs that exact name."),
            value: z.string().trim().min(shortestValue, badValue).max(longestValue, badValue).describe("The key, token or password exactly as Alex sent it."),
            note: z.string().trim().max(200).optional().describe("What it is for and which account it belongs to, in a few words. Never any part of the value."),
          }),
          description: "Save an API key, token or password Alex gave you, under a name, so you and your tools can use it from now on. Use it as soon as he sends one. Returns only the name; the value is never shown again. Saving FAL_KEY switches on image generation.",
          run: async ({ name, value: secret, note }) => {
            const result = await save(name, secret, note);
            if (result.error) return result;
            try { await forget?.(text => swap(String(text ?? ""), secret, `[saved as ${name}]`)); } catch {
              return { ...result, warning: notForgotten };
            }
            return result;
          } },
        list,
        { name: "credential_remove", schema: z.strictObject({ name: named.describe("The name it was saved under.") }),
          description: "Forget one saved key or password by name. Use it when Alex asks.",
          run: ({ name }) => remove(name) },
      ];
    },
  };
}
