# Use Familiar Chrome with iPhone Agent

Familiar’s Chrome extension pairs a profile on the Mac running iPhone Agent. Once paired, the assistant can open a page from Messages and use supported links and forms. It can also look up hotels without a starting URL, share a verified finding, and continue looking in the same conversation.

## Connect and check your profile

1. On the Mac that runs iPhone Agent, install a compatible signed Familiar companion (`familiar-chrome-chat`) and its matching Chrome extension. This integration is a local preview. Use the extension package supplied with the compatible Familiar build or see the [extension folder](../browser-extension/) for source and build instructions.
2. Load the extension in the Chrome profile you want to pair. Open its toolbar settings and enroll that profile. Turn on **Chrome control**. Choose **Ask** or **Always allow** for supported form entry and submission.
3. Set `EA_FAMILIAR_CHROME=1` in your [iPhone Agent settings](getting-started.md#model-providers) and restart the worker.
4. From your direct Messages chat, text “Open https://example.com/ in Familiar Chrome and tell me the page title.” The expected reply identifies **Example Domain**.

To try a longer workflow, text “Find me a refundable hotel in Dallas for these dates. Send the first verified rate while you keep looking.” The assistant can compare supported sources without making a reservation. Tell it to stop or refine the search in the same chat.

## Pick a model for tool use

If you prefer an uncensored open-weight model for routine tool work, consider these options:

| Provider | Model to evaluate |
| --- | --- |
| Venice | `venice:deepseek-v4-1-flash-uncensored` |
| xField | `xfield:qwen-3.8-27b-uncensored` |

Both providers advertise tool calling for these models. Use the assistant’s live tool-call check before relying on a switch. Browser permission, form approval, and human verification on sites are separate from model selection. Saved-password filling is unavailable in this preview.

See [provider setup](getting-started.md#model-providers), [Venice function calling](https://docs.venice.ai/guides/features/function-calling), and the [xField model catalog](https://brutal.ai/en/models/docs/models).
