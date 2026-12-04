# Model providers

Which service answers the assistant's model calls. OpenRouter is the default; Venice and xfield are chosen with `EA_PROVIDER`. A model can be named `provider:model` wherever a model is named.

## Files

| File | Its one job |
| --- | --- |
| [`provider-descriptors.mjs`](provider-descriptors.mjs) | The closed set of providers and one descriptor each: address, key names, models, fixed request fields and what the provider can do. |
| [`read-provider-setting.mjs`](read-provider-setting.mjs) | Reads `EA_PROVIDER` and returns the provider or a plain error. |
| [`parse-model-reference.mjs`](parse-model-reference.mjs) | Splits `provider:model`; a name with no provider prefix belongs to the default provider. |
| [`read-provider-usage.mjs`](read-provider-usage.mjs) | Turns a provider's usage object into prompt, completion and cached tokens and a cost, or `null` when there is none. |
| [`explain-provider-failure.mjs`](explain-provider-failure.mjs) | One plain sentence for a failed call, naming the provider. OpenRouter keeps its original wording. |
| [`create-completion-client.mjs`](create-completion-client.mjs) | Makes the `complete(messages, tools, options)` function for one provider: posts to its address, applies its fixed fields and reasoning budget, retries a length stop once, parses the reply and reports usage. The key goes only in the `authorization` header. |
| [`providers.test.mjs`](providers.test.mjs) | The tests for this folder. |

The reasons are in [decision 018](../docs/decisions/018-the-assistant-can-run-on-more-than-one-model-provider.md). No key is ever stored here.
