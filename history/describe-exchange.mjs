const collapse = value => String(value ?? "").replace(/\s+/g, " ").trim();

function cut(value, longest) {
  if (value.length <= longest) return value;
  const space = value.lastIndexOf(" ", longest);
  return `${value.slice(0, space > longest * 0.6 ? space : longest).trimEnd()}…`;
}

const firstSentence = value => collapse(value).match(/^.*?[.!?](?=\s|$)/)?.[0] ?? collapse(value);

export const exchangeId = seq => `t${seq}`;

export function exchangeSeq(id) {
  const found = /^t([1-9]\d{0,9})$/.exec(String(id));
  return found ? Number(found[1]) : null;
}

export function describeExchange(transcriptTurn) {
  return {
    id: exchangeId(transcriptTurn.seq),
    at: new Date(transcriptTurn.at).toISOString(),
    title: cut(collapse(transcriptTurn.user) || "(no text)", 80),
    summary: cut(firstSentence(transcriptTurn.assistant) || "(no reply)", 160),
    ...(transcriptTurn.tools?.length ? { tools: transcriptTurn.tools.slice(0, 6) } : {}),
  };
}
