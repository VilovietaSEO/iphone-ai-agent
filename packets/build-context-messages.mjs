export const contextMessageRole = "system";

export const buildContextMessages = ({ systemText, packetsText }) => [
  { role: "system", content: systemText },
  { role: contextMessageRole, content: packetsText },
];
