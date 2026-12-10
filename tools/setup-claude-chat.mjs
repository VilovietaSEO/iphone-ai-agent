import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, readlink, rename, rm, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const bridge = join(homedir(), ".aa-personal-assistant", "coding-chats");
const channel = "claude-chat-channel.mjs";
const source = new URL(`../adapters/${channel}`, import.meta.url);
const manifest = new URL("./claude-chat-runtime/package.json", import.meta.url);
const lock = new URL("./claude-chat-runtime/npm-shrinkwrap.json", import.meta.url);

async function ownerDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) {
    throw new Error("Use an owner-only directory for the coding chat bridge.");
  }
}

async function verify(runtime) {
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import { listSessions, getSessionInfo, getSessionMessages } from "@anthropic-ai/claude-agent-sdk";
    import { Server } from "@modelcontextprotocol/sdk/server/index.js";
    import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
    if ([listSessions, getSessionInfo, getSessionMessages, Server, StdioServerTransport]
      .some(value => typeof value !== "function")) process.exit(1);
  `], { cwd: runtime, stdio: "inherit", timeout: 15_000 });
}

try {
  await ownerDirectory(bridge);
  const hash = createHash("sha256");
  for (const input of [source, manifest, lock]) hash.update(await readFile(input));
  const version = "claude-runtime-" + hash.digest("hex").slice(0, 20);
  const entry = join(bridge, channel);
  const current = await readlink(entry).catch(error => {
    if (!["ENOENT", "EINVAL"].includes(error.code)) throw error;
    return "";
  });
  const [currentVersion, currentChannel, extra] = current.split("/");
  const currentSuffix = currentVersion.startsWith(version + "-") && currentVersion.slice(version.length + 1);
  let ready = false;
  if (currentChannel === channel && extra === undefined && /^[a-zA-Z0-9]+$/.test(currentSuffix || "")) {
    try {
      const installed = join(bridge, currentVersion);
      await ownerDirectory(installed);
      const installedChannel = await readFile(entry);
      if (installedChannel.equals(await readFile(source))) {
        await verify(installed);
        ready = true;
      }
    } catch {
      console.error("Repairing the installed Claude chat dependencies.");
    }
  }
  if (!ready) {
    const next = await mkdtemp(join(bridge, version + "-"));
    try {
      await copyFile(manifest, join(next, "package.json"));
      await copyFile(lock, join(next, "npm-shrinkwrap.json"));
      await copyFile(source, join(next, channel));
      await chmod(join(next, channel), 0o600);
      execFileSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
        cwd: next, stdio: "inherit", timeout: 300_000,
      });
      await verify(next);
      const link = join(next, ".publish");
      await symlink(join(basename(next), channel), link);
      await rename(link, entry);
    } catch (error) {
      await rm(next, { recursive: true, force: true });
      throw error;
    }
  }
  console.log(`Claude chat dependencies are ready. Channel path: ${join(bridge, channel)}`);
} catch (error) {
  console.error(`Claude chat dependency setup failed. ${error.message}`);
  process.exitCode = 1;
}
