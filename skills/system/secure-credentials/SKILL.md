---
name: secure-credentials
description: Check available credential names and help the owner manage logins, API keys and tokens privately.
tools: [credential_list]
---

# Secure Credentials

Use a credential through its authorized service. When a task needs authentication, check `credential_list` for the matching saved credential and provider route before asking the owner for anything. Pass the saved name to the authorized tool and let the tool supply the value. Ask only if the required credential is missing or the account cannot be identified. Never read a value into the conversation, place it in a tool argument, or relay it to another account, app or recipient. A saved name does not authorize an external action.

The owner can ask in their own words to save a credential in a direct iMessage. If they share a credential first, a follow-up like “Store it” saves the pending value. The Messages worker handles the value privately and sends a masked receipt after the write. A clear request to update or replace authorizes changing an existing value. Use the receipt and the saved name as evidence of storage.

For private terminal entry, `iphone-ai-agent credentials set NAME` hides input. Use `iphone-ai-agent credentials list` to list names and `iphone-ai-agent credentials remove NAME` to remove a saved entry. Runtime provider and connection settings are loaded when the agent starts. Use the provider's own sign-in flow for account connections that support it.
