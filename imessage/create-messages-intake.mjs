export function createMessagesIntake({ cursor, signal, baseline, route, verifyChat, admit, admitVerifiedText, wakeTimers, fail, observeAdmission = () => {} }) {
  let hasBaseline = cursor !== null;
  const admitted = new Set();
  async function receiveWatchEvent(watchEvent) {
    const observed = performance.now();
    if (signal.aborted) return "stopped";
    if (!hasBaseline) {
      try {
        await baseline(watchEvent.id);
        hasBaseline = true;
      } catch {
        fail("Messages worker settlement failed. Restart to resume unfinished work.");
        return "work-failed";
      }
    }
    let routed = route(watchEvent);
    const ownerText = typeof routed === "string" ? routed : routed?.ownerText ?? null;
    if (routed !== null && typeof routed !== "string") routed = await routed.find().catch(() => null);
    if (routed === null) return "rejected";
    if (signal.aborted) return "stopped";
    const verifyStarted = performance.now();
    let verified;
    try {
      verified = await verifyChat(watchEvent.chat_id);
    } catch {
      if (signal.aborted) return "stopped";
      fail("Messages chat verification unavailable. Restart to resume unfinished work.");
      return "verification-unavailable";
    }
    if (!verified) return "rejected";
    const verifiedAt = performance.now();
    if (signal.aborted) return "stopped";
    const text = typeof routed === "string" ? routed : await routed.text().catch(() => null);
    if (typeof text !== "string" || !text) return "rejected";
    if (signal.aborted) return "stopped";

    const admittedOwnerMessage = { rowId: watchEvent.id, text, chatId: watchEvent.chat_id };
    observeAdmission({ total: performance.now() - observed, verification: verifiedAt - verifyStarted });
    // The attachment lookup can return the original owner text unchanged.
    // Extracted media text is separate from what the owner typed.
    const accepted = text === ownerText ? admitVerifiedText?.(admittedOwnerMessage) : undefined;
    const work = (accepted ?? admit(admittedOwnerMessage, ownerText)).then(() => {
      if (!signal.aborted) wakeTimers();
    }).catch(error => {
      if (signal.aborted && error?.name === "AbortError") return;
      fail("Messages worker settlement failed. Restart to resume unfinished work.");
    });
    admitted.add(work);
    void work.then(() => { admitted.delete(work); }, () => { admitted.delete(work); });
    return "admitted";
  }
  return { receiveWatchEvent, settled: () => Promise.all([...admitted]) };
}
