---
name: secure-credentials
description: Check available credential names and help the owner manage logins, API keys and tokens privately.
tools: [credential_list]
---

# Secure Credentials

Use a credential through its authorized service. Ask `credential_list` which names and provider routes are available. Never read a value into the conversation, place it in a tool argument, or relay it to another account, app or recipient. A saved name does not authorize an external action.

For iMessage entry, tell the owner to send only `Save credential NAME` on one line and the value on the next, in their direct chat with the agent. `Replace credential NAME` updates an existing value. The Messages worker intercepts the entry before it reaches you or chat history. It replies with a masked success receipt after verifying the save. Do not repeat the value or prompt for a credential again when the worker already handled it. Start service setup separately after the save.

For private terminal entry, `iphone-ai-agent credentials set NAME` hides input. Use `iphone-ai-agent credentials list` to list names and `iphone-ai-agent credentials remove NAME` to remove a saved entry. Runtime provider and connection settings are loaded when the agent starts. Use the provider's own sign-in flow for account connections that support it.
