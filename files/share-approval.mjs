import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { z } from "zod";
import { ExpenseAttachmentError, expenseAttachmentName, sentExpenseAttachment } from "./messages-source.mjs";
import { shareOrigin } from "./share-input.mjs";
import { shareGatewayHeader } from "./share-server.mjs";
import { openShareStore, shareDigest } from "./share-store.mjs";

export class SharePreviewError extends Error {}

const fileSchema = z.strictObject({
  fileName: z.string().regex(expenseAttachmentName),
  expiresAt: z.iso.datetime({ precision: 0 }),
});
export const shareExpenseTool = {
  name: "share_expense_file", schema: fileSchema, write: true,
  description: "Prepare a revocable guest link to an editable expense HTML attachment already sent in this direct chat. Use only when the owner wants to share a file by link. Name the exact .html attachment and use the expiration the owner chose, as UTC with seconds. Ask for whichever detail is missing. Approval returns the link to this chat for the owner to forward.",
};

const blocked = text => ({ status: "blocked", text });

export function createShareApproval({ origin: configured, dataDir, now = Date.now, readSource = sentExpenseAttachment, fetcher = fetch }) {
  if (!configured) return undefined;
  const origin = shareOrigin(configured);
  const bindingFor = ({ messageId, body }) =>
    createHash("sha256").update(JSON.stringify([origin, messageId, body])).digest("hex");

  async function checkGateway(path, expected, signal, options) {
    const timeout = AbortSignal.timeout(3000);
    try {
      const response = await fetcher(origin + path, { ...options, redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      const available = response.ok && expected(response.headers);
      await response.body?.cancel();
      return available;
    } catch {
      return false;
    }
  }

  const gatewayAvailable = signal => checkGateway("/share", headers => headers.get(shareGatewayHeader) === "1", signal);
  const verifyGrant = (token, body, signal) => checkGateway("/file", headers => headers.get("etag") === `"${shareDigest(body)}"`, signal,
    { method: "HEAD", headers: { Authorization: "Bearer " + token } });

  function revoke(grantId) {
    try {
      const store = openShareStore({ dataDir, now });
      try { store.revoke(grantId); } finally { store.close(); }
    } catch { return false; }
    return true;
  }

  return {
    name: shareExpenseTool.name,
    label: "Expense file sharing",
    schema: fileSchema.extend({ chatId: z.int().positive() }),
    admits: (args, chatId) => args.chatId === chatId,
    async preview({ fileName, expiresAt, chatId }, signal) {
      if (!(Date.parse(expiresAt) > now())) throw new SharePreviewError("Choose a future expiration for the expense link.");
      let attachment;
      try { attachment = await readSource({ chatId, name: fileName }); }
      catch (error) {
        if (error instanceof ExpenseAttachmentError) throw new SharePreviewError(error.message);
        throw error;
      }
      if (!await gatewayAvailable(signal)) throw new SharePreviewError("The configured private Files gateway did not respond. No link was created.");
      return { binding: bindingFor(attachment), details: `Create a link for “${fileName}” that expires on ${expiresAt.slice(0, 10)} at ${expiresAt.slice(11, 16)} UTC? Anyone with the link can open the file until it expires or you revoke it. I’ll send the link here for you to forward.` };
    },
    async execute({ fileName, expiresAt, chatId }, { request, signal, binding, canProceed }) {
      const until = Date.parse(expiresAt);
      const changed = blocked("That attachment or its approval is no longer current. No link was created.");
      if (request.chatId !== chatId || request.approval !== "owner" || until <= now() || signal?.aborted) return changed;
      if (!await gatewayAvailable(signal)) return blocked("The configured private Files gateway did not respond. No link was created.");
      let attachment;
      try { attachment = await readSource({ chatId, name: fileName }); } catch { return changed; }
      if (binding !== bindingFor(attachment)) return changed;
      await mkdir(dataDir, { recursive: true, mode: 0o700 });
      if (!await canProceed() || signal?.aborted || until <= now()) return changed;
      const store = openShareStore({ dataDir, now });
      let grant;
      try { grant = store.share(attachment.body, until, { chatId, fileName }); } finally { store.close(); }
      let verified = false;
      try {
        verified = await verifyGrant(grant.token, attachment.body, signal) && await canProceed() && !signal?.aborted;
      } finally {
        if (!verified && !revoke(grant.grantId)) throw new Error("The failed share grant could not be revoked.");
      }
      if (!verified) return blocked("The gateway could not confirm access to the approved file or the approval changed. I revoked the link.");

      const text = `I created the expiring link for “${fileName}”. Link ID ${grant.grantId}.`;
      return {
        status: "confirmed", text,
        privateOwnerText: `${origin}/share#${grant.token}\n\n${text}`,
        discardPrivateOwnerOutput: () => revoke(grant.grantId),
      };
    },
  };
}
