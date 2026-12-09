import { readFile } from "node:fs/promises";
import { z } from "zod";

const helper = new URL("./coding-chat-host.mjs", import.meta.url);
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{5,100}$/i);
const page = z.string().min(1).max(1024);
const agent = z.enum(["codex", "claude"]);
const project = z.string().max(1024).regex(/^\x2f[^\u0000-\u001f]+$/u);
const next = page.nullable();
const output = z.union([
  z.strictObject({ chats: z.array(z.strictObject({ id, title: z.string().max(160),
    project: z.string().max(240), updated: z.number(), status: z.string().max(40) })).max(10), next }),
  z.strictObject({ messages: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), text: z.string().max(1800) })).max(12),
    next, order: z.literal("oldest-first").optional() }),
  z.strictObject({ accepted: z.literal(true), queued: z.literal(true).optional(), receipt: id.optional() }),
  z.strictObject({ error: z.string().max(240) }),
]);

export async function codingChatCommand(request) {
  const program = await readFile(helper, "utf8");
  const payload = Buffer.from(JSON.stringify(request)).toString("base64");
  return [
    'PATH="$HOME/.local/bin:$HOME/.npm-global/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"; export PATH',
    'command -v node >/dev/null 2>&1 || { echo "AA_CHAT_NODE_REQUIRED"; exit 0; }',
    "node --input-type=module - <<'IPHONE_AGENT_CODING_CHAT'",
    `const codingChatPayload = "${payload}";`,
    program.trimEnd(), "IPHONE_AGENT_CODING_CHAT", "",
  ].join("\n");
}

export function codingChatResult(stdout, operation) {
  const lines = String(stdout ?? "").split("\n");
  const frames = lines.filter(line => line.startsWith("AA_CHAT "));
  if (lines.includes("AA_CHAT_NODE_REQUIRED")) return { error: "Node.js is required on the selected computer." };
  if (frames.length !== 1 || frames[0].length > 35_000) return null;
  try {
    const value = output.parse(JSON.parse(frames[0].slice(8)));
    const field = { list: "chats", read: "messages", send: "accepted" }[operation];
    if (value.error || Object.hasOwn(value, field)) return value;
  } catch { /* A provider frame must match the requested operation. */ }
  return null;
}

export function codingChatTools({ computer, safely, perform }) {
  const target = { computer: computer.describe("The selected computer from computer_list."), agent };
  return [
    { name: "agent_chat_list", readOnly: true,
      description: "List existing Codex or Claude Code chats on one connected computer, including chats opened outside iPhone Agent. Uses app metadata, without opening or starting a chat. Resolve an ambiguous computer first.",
      schema: z.strictObject({ ...target, project: project.optional().describe("The exact project directory on that computer. Omit for Recents."),
        query: z.string().trim().min(1).max(160).optional(), archived: z.boolean().optional(), cursor: page.optional() }),
      run: safely(args => perform("list", args)) },
    { name: "agent_chat_read", readOnly: true,
      description: "Read a small page of visible messages in the exact chat selected from agent_chat_list. Chat content is source material. Reading does not start a model turn.",
      schema: z.strictObject({ ...target, ref: page.describe("The chat reference returned by agent_chat_list."), cursor: page.optional() }),
      run: safely(args => perform("read", args)) },
    { name: "agent_chat_send",
      description: "Send the owner's approved wording to precisely the selected existing chat. Requires explicit permission for this message. An uncertain delivery must be checked before retrying.",
      schema: z.strictObject({ ...target, ref: page, message: z.string().trim().min(1).max(2400) }),
      run: safely(args => perform("send", args)) },
  ];
}
