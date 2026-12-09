# Use existing coding chats from Messages

Enable the Coding Agents feature and connect the computer where you use Codex or Claude Code. Use the same operating system account and app profile that own the chats. Node.js must be on that computer. The bridge uses the pinned SSH connection when the coding app is on a separate machine.

1. Text “Allow browsing Codex chats on my MacBook” using the name iPhone Agent already knows for that computer. Do this separately for Claude Code if you want both. Wait for the confirmation.
2. Ask iPhone Agent to find a recent or project chat and name the exact result you want. If there are similar names, give the project or date.
3. Text something like “In the Codex chat named Homepage tests on my MacBook, send exactly ‘Summarize the test results.’” A submission receipt means the app accepted the prompt. Ask iPhone Agent to check the chat when you want the answer.

You can revoke browsing by naming the same app and computer. A browse grant covers titles and short transcript excerpts. Every send needs your approval for its exact destination and wording.

## Codex

The selected computer needs a signed-in Codex installation with App Server support. Sending requires the native chat queue. Keep the intended chat open so its existing session can take the prompt. The bridge uses the selected chat's existing model and tool permissions. Update Codex if it cannot return a queue receipt. If submission is uncertain, check the original chat before trying again.

[Codex App Server](https://developers.openai.com/codex/app-server/)

## Claude Code

Browsing uses the Claude Agent SDK. Sending uses a native Claude Code channel enabled in the exact session. Channels are in research preview. Your Claude Code account and organization must support and allow them. An ordinary session that is already open must be reopened with the channel enabled.

On the computer running Claude Code, install the optional dependencies under the same OS account. From a local checkout of this release:

```sh
bridge="$HOME/.aa-personal-assistant/coding-chats"
mkdir -p -m 700 "$bridge"
npm install --prefix "$bridge" @anthropic-ai/claude-agent-sdk@0.3.337 @modelcontextprotocol/sdk@1.32.2
install -m 600 adapters/claude-chat-channel.mjs "$bridge/claude-chat-channel.mjs"
```

Configure a stdio MCP server named `iphone-agent` for that session. Use the absolute paths for Node.js and the installed bridge, and set the exact Claude Code session UUID. Save this config for your own use.

```json
{
  "mcpServers": {
    "iphone-agent": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/claude-chat-channel.mjs"],
      "env": { "IPHONE_AGENT_CLAUDE_SESSION_ID": "your-session-uuid" }
    }
  }
}
```

Keep the session's normal tool permissions. Reopen the original session with `claude --resume <session-id> --mcp-config <config-file>` and select the channel using the Claude Code setup supported by your account. Anthropic documents a development-channel option for testing custom channels you control. The development prompt is a separate opt-in. iPhone Agent cannot turn it on for you or approve tool requests from the destination chat.

[Claude Code channels](https://code.claude.com/docs/en/channels) · [Custom channel setup](https://code.claude.com/docs/en/channels-reference)
