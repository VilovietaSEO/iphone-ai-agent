export const approvalModes = ["ask", "proceed"];

export const ownerApprovalMode = state => state.approvalMode === "proceed" ? "proceed" : "ask";

export function ownerApprovalCommand(text) {
  const command = /^(?:approval mode|approvals)\s*:\s*(ask|proceed)[.!]?$/i.exec(text.trim());
  if (command) return { mode: command[1].toLowerCase() };
  if (/^(?:show |check )?(?:my )?(?:approval mode|approval settings|approvals)[.!?]?$/i.test(text.trim())) return {};
  return null;
}

export const approvalStatus = mode => mode === "proceed"
  ? "Approval mode is Proceed. I’ll use available tools for work you request without asking you to approve each step. Text “Approvals: ask” to restore approval prompts."
  : "Approval mode is Ask. I’ll check when a tool action needs your approval. Text “Approvals: proceed” to turn off those prompts for work you request.";
