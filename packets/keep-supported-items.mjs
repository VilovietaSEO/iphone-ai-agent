import { saidSections } from "./packet-registry.mjs";
import { toolPreferenceSections } from "./packet-registry.mjs";

const norm = value => value.replace(/\s+/g, " ").trim().toLowerCase();

const allowedSections = Object.freeze({
  preferences: Object.values(saidSections),
  tools: Object.values(toolPreferenceSections),
});

export const keepSupportedItems = ({ packetName, parsedReply, exchanges, knownInterestIds = [] }) => {
  const said = exchanges.map(exchange => norm(exchange.user));
  const hisWords = quote => said.some(text => text.includes(norm(quote)));
  const sections = allowedSections[packetName];
  return {
    items: parsedReply.items
      .filter(item => hisWords(item.quote))
      .filter(item => !sections || sections.includes(item.section))
      .map(({ quote, ...item }) => ({ ...item, note: packetName })),
    interests: (parsedReply.interests ?? []).filter(item => hisWords(item.quote)),
    motions: (parsedReply.motions ?? []).filter(item => hisWords(item.quote) && knownInterestIds.includes(item.id)),
  };
};
