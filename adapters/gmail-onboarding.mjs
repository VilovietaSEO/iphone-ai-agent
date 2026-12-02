import { connectionIsReady, fetchConnectionInventory } from "./mcp-client.mjs";

export async function gmailConnectionInventory(key, request = fetch) {
  const { connections, omittedConnections } = await fetchConnectionInventory(key, request, 12_000, "Gmail connections are unavailable.");
  return {
    connections: connections.filter(connection => connectionIsReady(connection) &&
      ["google-mail", "gmail"].includes(connection.providerConfigKey ?? connection.provider) &&
      connection.readTools?.some(tool => (typeof tool === "string" ? tool : tool.name) === "list-messages")),
    omittedConnections,
  };
}

export async function gmailConnections(key, request = fetch) {
  return (await gmailConnectionInventory(key, request)).connections;
}

export async function listGmailConnections(key, request = fetch) {
  return (await gmailConnections(key, request)).length;
}

export async function startGmailConnection(key, request = fetch) {
  const response = await request("https://mcpscraper.dev/connections/session", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(18_000),
    headers: { "x-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ providerConfigKey: "google-mail" }),
  });
  if (!response.ok) throw new Error("Gmail authorization is unavailable.");
  const result = await response.json();
  const link = new URL(result.connectLink);
  if (result.ok !== true || link.origin !== "https://accounts.google.com" ||
      !link.pathname.startsWith("/o/oauth2/") || link.username || link.password) {
    throw new Error("Gmail authorization did not return a trusted Google link.");
  }
  return link.href;
}
