const unavailable = () => Promise.reject(new Error("MCP tool unavailable."));

const noConnections = async () => ({ connections: [], omittedConnections: 0 });

export function createNullMcpClient() {
  return {
    connected: false,
    reads: [],
    granted: [],
    catalog: [],
    instructions: null,
    labels: () => [],
    refresh: async () => false,
    has: () => false,
    call: unavailable,
    callWhole: unavailable,
    connectionInventory: noConnections,
    connections: async () => (await noConnections()).connections,
  };
}
