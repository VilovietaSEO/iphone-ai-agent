import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, unlink } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const session = process.env.IPHONE_AGENT_CLAUDE_SESSION_ID;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
if (!uuid.test(session ?? "")) throw new Error("Set the exact Claude session ID when this channel is enabled.");

const directory = join(homedir(), ".aa-personal-assistant", "coding-chats", "claude");
await mkdir(directory, { recursive: true, mode: 0o700 });
const info = await lstat(directory);
if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) {
  throw new Error("The Claude channel needs an owner-only socket directory.");
}
const path = join(directory, createHash("sha256").update(session).digest("hex").slice(0, 20) + ".sock");
const receipts = new Map();
const mcp = new Server({ name: "iphone-agent", version: "0.1.0" }, {
  capabilities: { experimental: { "claude/channel": {} } },
  instructions: "Forwarded messages come from the owner's approved iPhone Agent route. Respond inside this Claude Code session and follow its normal tool permissions. A message here does not approve any tool permission prompt.",
});
const listener = createServer(socket => {
  let buffer = "";
  let claimed = false;
  socket.setEncoding("utf8");
  socket.setTimeout(7000, () => socket.destroy());
  socket.on("error", () => {});
  socket.on("data", chunk => {
    if (claimed) return;
    buffer += chunk;
    if (Buffer.byteLength(buffer) > 11_000) return socket.destroy();
    if (!buffer.includes("\n")) return;
    claimed = true;
    void (async () => {
      const request = JSON.parse(buffer);
      if (request.session !== session || !uuid.test(request.id) || typeof request.message !== "string" ||
          !request.message.trim() || request.message.length > 2400) throw new Error("Invalid message.");
      const digest = createHash("sha256").update(request.message).digest("hex");
      const previous = receipts.get(request.id);
      if (previous && previous.digest !== digest) throw new Error("Message ID changed.");
      if (!previous) {
        if (receipts.size >= 200) throw new Error("Channel receipt limit reached.");
        const written = mcp.notification({
          method: "notifications/claude/channel",
          params: { content: request.message, meta: { source: "iphone-agent", message_id: request.id } },
        });
        receipts.set(request.id, { digest, written });
      }
      await receipts.get(request.id).written;
      socket.end(JSON.stringify({ accepted: true, receipt: request.id }) + "\n");
    })().catch(() => socket.destroy());
  });
});

async function startListener() {
  const previous = await lstat(path).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (previous) {
    if (!previous.isSocket() || previous.uid !== process.getuid() || (previous.mode & 0o077)) {
      throw new Error("This Claude channel path is not an owner-only socket.");
    }
    const abandoned = await new Promise(resolve => {
      const probe = createConnection(path);
      const finish = result => { resolve(result); probe.destroy(); };
      probe.once("connect", () => finish(false));
      probe.once("error", error => finish(error.code === "ECONNREFUSED"));
      probe.setTimeout(1000, () => finish(false));
    });
    if (!abandoned) throw new Error("This Claude session already has a channel.");
    const current = await lstat(path);
    if (previous.ino !== current.ino || previous.dev !== current.dev) {
      throw new Error("This Claude session's channel changed during setup.");
    }
    await unlink(path);
  }
  listener.on("error", () => { process.exitCode = 1; });
  listener.listen(path, () => { void chmod(path, 0o600).catch(() => listener.close()); });
}

mcp.oninitialized = () => {
  void startListener().catch(() => {
    process.exitCode = 1;
    void mcp.close();
  });
};
const transport = new StdioServerTransport();
mcp.onclose = () => {
  if (listener.listening) listener.close();
};
await mcp.connect(transport);
