const unwrap = raw => {
  if (Array.isArray(raw) && raw.length === 1 && raw[0].type === "text") {
    try { return JSON.parse(raw[0].text); } catch { return raw[0].text; }
  }
  return raw;
};

export function readToolResult(result, hide = text => text) {
  if (result.isError) {
    const failure = new Error("MCP tool failed.");
    const said = Array.isArray(result.content) ? result.content.filter(item => item?.type === "text" && typeof item.text === "string").map(item => item.text).join("\n") : "";
    failure.toolError = hide((said.trim() || "The tool reported an error and did not say why.").slice(0, 2000));
    throw failure;
  }
  return unwrap(result.structuredContent ?? result.content);
}
