import { z } from "zod";
import { expenseAttachmentName } from "./messages-source.mjs";
import { openShareStore } from "./share-store.mjs";

const fileName = z.string().regex(expenseAttachmentName);
const listSchema = z.strictObject({ fileName: fileName.optional() });
const revokeSchema = z.strictObject({ grantId: z.uuid() });

export const listExpenseLinksTool = {
  name: "list_expense_file_links", schema: listSchema, readOnly: true,
  description: "Find active expense-file links issued in this chat. Returns names, expirations and link IDs. Supply the exact .html filename when the owner refers to a particular file. Use the results to identify the exact link or ask which one when more than one matches.",
};

export const revokeExpenseLinkTool = {
  name: "revoke_expense_file_link", schema: revokeSchema, write: true,
  description: "Preview revoking one active expense-file link issued in this chat. Use only when the owner asks to stop guest access to that link. Pass the exact link ID, found by listing links when needed. The approval applies to one link and leaves the original file accessible to the owner.",
};

export function createShareManagement({ dataDir, now = Date.now }) {
  const withStore = (operation, readOnly = true) => {
    const store = openShareStore({ dataDir, now, readOnly });
    try { return operation(store); } finally { store.close(); }
  };
  const unavailable = "No active expense link matches that ID in this chat.";
  return {
    list({ chatId, fileName: name }) {
      try {
        return withStore(store => {
          const { links, hasMore } = store.linksForChat(chatId, name);
          return { links: links.map(link => ({ ...link, expiresAt: new Date(link.expiresAt).toISOString() })), hasMore };
        });
      } catch (error) {
        if (error.code === "ENOENT") return { links: [], hasMore: false };
        return { error: "The Mac could not read the private Files store. Check that it has been initialized." };
      }
    },
    revoke: {
      name: revokeExpenseLinkTool.name,
      label: "Revoke an expense file link",
      schema: revokeSchema.extend({ chatId: z.int().positive() }),
      admits: (args, chatId) => args.chatId === chatId,
      async preview({ grantId, chatId }) {
        let grant;
        try { grant = withStore(store => store.grantForChat(grantId, chatId)); }
        catch (error) { if (error.code === "ENOENT") return null; throw error; }
        if (!grant || grant.revokedAt !== null || grant.expiresAt <= now()) return null;
        return { details: `Revoke link ${grantId} for “${grant.fileName}”? Guests using this link will lose access. You can still open the original file.` };
      },
      async execute({ grantId, chatId }, { request, signal, canProceed }) {
        if (request.chatId !== chatId || request.approval !== "owner" || !await canProceed() || signal?.aborted) {
          return { status: "blocked", text: "That approval is no longer current. I didn’t revoke a link." };
        }
        const revoked = withStore(store => store.revokeForChat(grantId, chatId), false);
        return revoked ? { status: "confirmed", text: `I revoked link ${grantId}. You can still open the original file.` }
          : { status: "blocked", text: unavailable };
      },
    },
  };
}
