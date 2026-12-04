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
| [`create-completion-router.mjs`](create-completion-router.mjs) | Routes a completion to the selected provider's configured client. |
| [`configure-provider-models.mjs`](configure-provider-models.mjs) | Resolves the configured model and builds completion clients and model catalogs. |
| [`create-account-usage-reader.mjs`](create-account-usage-reader.mjs) | Reads account usage or balance when the provider offers it. |
| [`normalize-model-entry.mjs`](normalize-model-entry.mjs) | Adapts model catalog entries for lookup, model selection and the compaction limit. |
| [`providers.test.mjs`](providers.test.mjs) | The tests for this folder. |

See [Model providers](../docs/getting-started.md#model-providers) for setup and [decision 018](../docs/decisions/018-the-assistant-can-run-on-more-than-one-model-provider.md) for provider API evidence.
