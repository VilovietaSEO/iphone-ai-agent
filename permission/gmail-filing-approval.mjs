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

  function usableAccount(item) {
    return item &&
      [item.provider, item.providerConfigKey].some(name => ["gmail", "google-mail"].includes(name)) &&
      connectionIsReady(item) && item.actionsEnabled !== false;
  }

  function accountIdentity(account) {
    const address = account?.providerAccountEmail;
    return typeof address === "string" && durableTextIsSafe(address) && /^[^\s<>]+@[^\s<>]+$/u.test(address)
      ? { address, binding: digest([account.providerAccountId ?? null, address.toLowerCase()]) } : null;
  }

  const scope = ({ connectionId, action }, binding) => digest([tool.name, connectionId, action, binding]);
  const describe = (action, account) => `Gmail: ${actions[action]} messages in ${account}`;

  async function selectedAccount(connectionId) {
    const inventory = await mcp.connectionInventory();
    return accountIdentity(inventory.connections.find(item => item.connectionId === connectionId && usableAccount(item)));
  }

  return {
    name: tool.name, schema: tool.schema, label: "Gmail filing", allowProceed: true, scope,
    standingCapabilities: Object.entries(actions).map(([action, title]) => ({
      service: "Gmail", operation: action, description: `${title} messages in a specific connected mailbox`,
    })),
    async describeLegacyGrants(scopes) {
      const labels = new Map();
      const inventory = await mcp.connectionInventory();
      for (const item of inventory.connections.filter(usableAccount)) {
        const account = accountIdentity(item);
        if (!account) continue;
        for (const action of Object.keys(actions)) {
          const key = scope({ connectionId: item.connectionId, action }, account.binding);
          if (scopes.includes(key)) labels.set(key, describe(action, account.address));
        }
      }
      return labels;
    },
    async preview({ connectionId, messageId, action }, signal) {
      const account = await selectedAccount(connectionId);
      if (!account) return null;
      signal?.throwIfAborted();
      const result = await mcp.call("gmail_get_message", { connectionId, messageId, representation: "text", includeRawArtifact: false }, 20_000, signal);
      if (result?.ok !== true || result.message?.messageId !== messageId) return null;
      const subject = typeof result.message.subject === "string"
        ? result.message.subject.replace(/\s+/gu, " ").trim().slice(0, 130) : "";
      if (subject && !durableTextIsSafe(subject)) return null;
      return { details: `${actions[action]} the message «${subject || "(no subject)"}» in Gmail account ${account.address}.`,
        binding: account.binding, grantLabel: describe(action, account.address) };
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
