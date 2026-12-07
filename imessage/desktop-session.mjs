import { runProgram } from "./voice-messages.mjs";

export async function canUseConsole({ uid = process.getuid?.(), run = runProgram } = {}) {
  if (!Number.isSafeInteger(uid) || uid <= 0) return false;

  // Read foreground users and the current screen lock from the same snapshot.
  // The per-session lock in SystemConfiguration can outlive an unlock.
  const registry = await run("/usr/sbin/ioreg", ["-a", "-l", "-d", "1"], { timeout: 1_500 });
  if (registry.code !== 0) return false;
  const json = await run("/usr/bin/plutil", ["-convert", "json", "-o", "-", "--", "-"], {
    input: registry.out,
    timeout: 1_500,
  });
  if (json.code !== 0) return false;

  try {
    const root = JSON.parse(json.out.toString());
    if (root?.IORegistryEntryName !== "Root" || root.IOConsoleLocked !== false ||
        !Array.isArray(root.IOConsoleUsers)) return false;
    const active = root.IOConsoleUsers.filter(session => session?.kCGSSessionOnConsoleKey === true);
    return active.length === 1 && active[0].kCGSSessionUserIDKey === uid &&
      active[0].kCGSessionLoginDoneKey === true;
  } catch {
    return false;
  }
}
