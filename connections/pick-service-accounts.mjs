import { connectionIsReady } from "../adapters/mcp-client.mjs";
import { connectedAccountSchema } from "./connection.mjs";

const mostReads = 12;
const providerOf = connection => String(connection?.provider ?? connection?.providerConfigKey ?? "").toLowerCase();
const namesOf = items => (Array.isArray(items) ? items.map(item => (typeof item === "string" ? item : item?.name)).filter(name => typeof name === "string" && name) : []);

export function pickServiceAccounts(inventory, service) {
  const rows = Array.isArray(inventory?.connections) ? inventory.connections : [];
  return rows.filter(connection => providerOf(connection).includes(service)).slice(0, 10).map(connection => {
    const working = connectionIsReady(connection);
    const reads = namesOf(connection.readTools);
    return connectedAccountSchema.parse({
      ...(connection.providerAccountEmail ?? connection.label ?? connection.providerAccountName
        ? { account: String(connection.providerAccountEmail ?? connection.label ?? connection.providerAccountName).slice(0, 120) } : {}),
      working, canAct: working && connection.actionsEnabled === true,
      reads: reads.slice(0, mostReads), readsMore: reads.length > mostReads,
    });
  });
}
