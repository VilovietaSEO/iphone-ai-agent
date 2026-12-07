import { createHash } from "node:crypto";
import { actionTools } from "../assistant/build-action-tools.mjs";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { connectionIsReady } from "../adapters/mcp-client.mjs";

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

const actions = {
  archive: "Archive", to_inbox: "Return to the inbox", mark_read: "Mark as read",
  mark_unread: "Mark as unread", star: "Star", unstar: "Unstar",
};

export function createGmailFilingApproval(mcp) {
  const tool = actionTools({ mcp }).find(item => item.name === "email_file");
  if (!tool || !mcp.has?.("gmail_get_message") || !mcp.connectionInventory) return null;

  async function selectedAccount(connectionId) {
    const inventory = await mcp.connectionInventory();
    const account = inventory.connections.find(item => item.connectionId === connectionId &&
      [item.provider, item.providerConfigKey].some(name => ["gmail", "google-mail"].includes(name)) &&
      connectionIsReady(item) && item.actionsEnabled !== false);
    const address = account?.providerAccountEmail;
    return typeof address === "string" && durableTextIsSafe(address) && /^[^\s<>]+@[^\s<>]+$/u.test(address)
      ? { address, binding: digest([account.providerAccountId ?? null, address.toLowerCase()]) } : null;
  }

  return {
    name: tool.name, schema: tool.schema, label: "Gmail filing", allowProceed: true,
    scope: ({ connectionId, action }, binding) => digest([tool.name, connectionId, action, binding]),
    async preview({ connectionId, messageId, action }, signal) {
      const account = await selectedAccount(connectionId);
      if (!account) return null;
      signal?.throwIfAborted();
      const result = await mcp.call("gmail_get_message", { connectionId, messageId, representation: "text", includeRawArtifact: false }, 20_000, signal);
      if (result?.ok !== true || result.message?.messageId !== messageId) return null;
      const subject = typeof result.message.subject === "string"
        ? result.message.subject.replace(/\s+/gu, " ").trim().slice(0, 130) : "";
      if (subject && !durableTextIsSafe(subject)) return null;
      return { details: `${actions[action]} the message «${subject || "(no subject)"}» in Gmail account ${account.address}.`, binding: account.binding };
    },
    async execute(payload, { signal, binding, canProceed }) {
      const account = await selectedAccount(payload.connectionId).catch(() => null);
      if (!account || account.binding !== binding) return { status: "blocked", text: "I couldn’t confirm the same Gmail account before filing. Nothing ran." };
      if (!(await canProceed()) || signal?.aborted) return { status: "blocked", text: "The permission changed before Gmail received the action. Nothing ran." };
      const result = await tool.run(payload);
      if (result.done !== payload.action) return { status: "unknown" };
      return { status: "confirmed", text: `Gmail confirmed the filing action: ${actions[payload.action].toLowerCase()}.` };
    },
  };
}
