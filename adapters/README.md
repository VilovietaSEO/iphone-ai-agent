# Adapters

Connects the assistant to programs, providers, services, and local files.

An adapter translates an outside service or program into assistant calls and results.

## Files

| File | Its one job |
| --- | --- |
| [`coding-agents.mjs`](coding-agents.mjs) | Runs supported coding assistants through their command-line interfaces. |
| [`coding-agents.test.mjs`](coding-agents.test.mjs) | Tests for coding agents. |
| [`connect-stdio-server.mjs`](connect-stdio-server.mjs) | Connects and invokes tools on a subprocess MCP server. |
| [`contact-prefetch.mjs`](contact-prefetch.mjs) | Finds related contacts and records before a turn. |
| [`create-null-mcp-client.mjs`](create-null-mcp-client.mjs) | Provides the MCP client interface when no remote client is configured. |
| [`credentials.mjs`](credentials.mjs) | Finds and handles configured credentials through the local runner. |
| [`credentials.test.mjs`](credentials.test.mjs) | Tests for credentials. |
| [`fal-images.mjs`](fal-images.mjs) | Offers image generation through the configured provider. |
| [`fal-images.test.mjs`](fal-images.test.mjs) | Tests for fal images. |
| [`find-program.mjs`](find-program.mjs) | Finds a named executable in supported locations. |
| [`gmail-onboarding.mjs`](gmail-onboarding.mjs) | Discovers Gmail connections and starts the sign-in flow. |
| [`hide-secrets.mjs`](hide-secrets.mjs) | Redacts secret values from tool text. |
| [`local-files.mjs`](local-files.mjs) | Finds and reads authorized files on the Mac. |
| [`local-files.test.mjs`](local-files.test.mjs) | Tests for local files. |
| [`mcp-boundary.test.mjs`](mcp-boundary.test.mjs) | Covers validation and response handling at the MCP boundary. |
| [`mcp-client-info.mjs`](mcp-client-info.mjs) | Defines the identity sent when connecting to MCP servers. |
| [`mcp-client.mjs`](mcp-client.mjs) | Connects and invokes tools over the remote MCP transport. |
| [`mcp-servers.mjs`](mcp-servers.mjs) | Combines configured server definitions and tool catalogs. |
| [`mcp-servers.test.mjs`](mcp-servers.test.mjs) | Tests for mcp servers. |
| [`memory-store.mjs`](memory-store.mjs) | Reads and writes remote assistant state and owner context. |
| [`model-usage.test.mjs`](model-usage.test.mjs) | Covers provider usage and account reporting. |
| [`null-mcp-client.test.mjs`](null-mcp-client.test.mjs) | Covers startup and calls with no remote MCP client. |
| [`openrouter-client.mjs`](openrouter-client.mjs) | Runs OpenRouter completions and reads account usage. |
| [`quote-command-line.mjs`](quote-command-line.mjs) | Quotes arguments when rendering a command line. |
| [`read-json-rpc-lines.mjs`](read-json-rpc-lines.mjs) | Decodes JSON-RPC messages from an MCP subprocess. |
| [`read-tool-result.mjs`](read-tool-result.mjs) | Extracts assistant-readable text from an MCP tool result. |
| [`refuse-server-command.mjs`](refuse-server-command.mjs) | Rejects disallowed server launch configurations. |
| [`saved-server-schema.mjs`](saved-server-schema.mjs) | Defines persisted MCP server settings. |
| [`stdio-server.test.mjs`](stdio-server.test.mjs) | Covers the subprocess MCP transport. |
| [`tailscale.mjs`](tailscale.mjs) | Finds and describes connected Tailscale devices. |
| [`tailscale.test.mjs`](tailscale.test.mjs) | Tests for tailscale. |
| [`thorbit-servers.mjs`](thorbit-servers.mjs) | Lists presets for supported MCP servers. |
| [`thorbit-servers.test.mjs`](thorbit-servers.test.mjs) | Tests for thorbit servers. |

Decision record [016](../docs/decisions/016-the-repository-root-holds-only-the-composition-root.md).
