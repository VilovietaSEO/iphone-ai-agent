export function describeCompaction({ at, through, archived, compactions, recovered }) {
  const moment = Number.isFinite(at) && Number.isFinite(new Date(at).getTime()) ? new Date(at) : null;
  const when = moment ? `on ${moment.toISOString().slice(0, 16).replace("T", " ")} UTC` : "earlier";
  return [
    `Compaction note: older conversation was compacted ${when}, through t${through}${archived ? ` (${archived} exchanges)` : ""}.`,
    `Nothing was deleted: the full text is kept. Search it with conversation_search and read it with conversation_open, for example t${through}.`,
    `This is compaction number ${compactions}${recovered ? ", and it has reduced detail, so look up the exact words when they matter" : ""}.`,
  ].join(" ");
}
