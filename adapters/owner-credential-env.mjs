import { constants, open } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const configuredCredentialNames = ["IMESSAGE_OPENROUTER_KEY", "OPENROUTER_API_KEY", "VENICE_API_KEY", "XFIELD_API_KEY", "MCP_SCRAPER_API_KEY", "FAL_KEY",
  "EA_PILOT_MAILGUN_READ_KEY", "EA_PILOT_MAILGUN_SEND_KEY"];
const limit = 1024 * 1024;

export function ownerCredentialPath(env) {
  const configured = env.EA_CREDENTIALS_ENV || env.CREDENTIALS_ENV_FILE;
  if (!configured) return join(homedir(), ".config", "aa-personal-assistant", "credentials.env");
  return configured.startsWith("~/") ? join(homedir(), configured.slice(2)) : resolve(configured);
}

export async function readOwnerCredentials(env, { profile = "EXECUTIVE_TEXT" } = {}) {
  const file = ownerCredentialPath(env);
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.size > limit) throw new Error();
    const bytes = Buffer.alloc(limit + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead > limit) throw new Error();
    const selected = Object.create(null);
    if (!/^[A-Z][A-Z0-9_]{1,31}$/.test(profile)) throw new Error();
    const entryPattern = new RegExp(`^${profile}__([A-Z][A-Z0-9_]{1,63})=(.*)$`);
    for (const line of bytes.toString("utf8", 0, bytesRead).split(/\r?\n/)) {
      const entry = entryPattern.exec(line.trim());
      if (!entry) continue;
      const [, name, encoded] = entry;
      if (Object.hasOwn(selected, name)) throw new Error();
      const value = encoded.startsWith('"') ? JSON.parse(encoded) : encoded;
      if (typeof value !== "string" || value.length > 4000) throw new Error();
      selected[name] = value;
    }
    return { values: selected };
  } catch (error) {
    return { values: Object.create(null), ...(error?.code !== "ENOENT" ? { unavailable: true } : {}) };
  } finally {
    await handle?.close();
  }
}

export function credentialRuntimeEnv(env, selected) {
  return { ...env, ...Object.fromEntries(configuredCredentialNames.flatMap(name =>
    !env[name]?.trim() && selected[name]?.trim() ? [[name, selected[name]]] : [])) };
}
