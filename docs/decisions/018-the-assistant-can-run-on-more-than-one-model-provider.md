# 018. The assistant can run on more than one model provider

## Context

The assistant talks to OpenRouter in six places. The owner wants it to run on Venice.ai and on xfield as well, chosen by `EA_PROVIDER`, with OpenRouter staying the default so an existing install changes nothing.

Venice was read on 2026-12-04 in two ways: from https://docs.venice.ai (the chat completions, models and error pages) and with small live calls on `deepseek-v4-1-flash-uncensored` and `glm-5-3-flash-uncensored`, a few cents in all, with the key read from the environment. xfield's account has no credit, so only `GET /models` was called. Each answer below says whether it was verified by a call, by the docs, or inferred.

- (a) Venice's own system prompt: the request field `venice_parameters: { include_venice_system_prompt: false }` (default `true`). Verified by the docs and by calls; it took a one-word prompt from about 1,500 prompt tokens to 19 to 37.
- (b) `GET /models`: `{ object: "list", type, data }`. Without `?type=` only text models come back; `type=all` returns every kind (`text`, `image`, `video`, `music`, `embedding`, `tts`, `upscale`, `inpaint`, `asr`, `decision`). A text entry has `id`, `type`, `object`, `owned_by`, `created`, `context_length` and `model_spec` with `name`, `pricing` (`input`, `output`, `cache_input`, each `{ usd, diem }` per million tokens), `availableContextTokens`, `maxCompletionTokens`, `capabilities` (`supportsFunctionCalling`, `supportsReasoning`, `reasoningEffortOptions`, `supportsVision` and others), `traits`, `offline`, `privacy`, and `uncensored` when true. Verified by a call (138 text models) and the docs. Both short-list models report function calling and reasoning, context 1,000,000 and 1,048,576.
- (c) Reasoning and `max_tokens`: reasoning tokens are drawn from the same budget as the visible answer. `max_completion_tokens` is the documented field and `max_tokens` is deprecated but accepted. A 20-token budget on `glm-5-3-flash-uncensored` ended with `finish_reason: "length"` after 10 reasoning tokens and a cut-off answer; an earlier live call on `zai-org-glm-5-2` returned an empty reply. The reasoning text is `message.reasoning_content`, and the count is `usage.completion_tokens_details.reasoning_tokens`. Verified by calls and the docs. Chosen: a floor of 600 tokens for reasoning models.
- (d) `usage`: `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`, plus `cache_read_input_tokens` beside them when a cache hit occurred (seen on a repeated 1,833-token prompt: 1,792 cached). Cost is a top-level `cost: { usd, diem }` of the response, not inside `usage`. Verified by calls. OpenRouter keeps `usage.cost` as a number.
- (e) Errors, body `{ "error": "<message>" }`, branch on status: bad key 401 `Authentication failed` and bad model 404 `Specified model not found: <id>` verified by calls. 402 (`INSUFFICIENT_BALANCE`, or a key spend limit), 403 (IP restriction or access disabled), 429 (`RATE_LIMIT_EXCEEDED`, `MODEL_OVERLOADED`, with `x-ratelimit-reset-requests` and `Retry-After`) and 503 (model offline or at capacity) are from the docs only, not provoked. A bad model may also be 400 `INVALID_MODEL` when the model does not serve the endpoint.
- (f) Balance and limits: the response headers of every chat call carry `x-venice-balance-usd` and `x-ratelimit-*`, verified by a call. `GET /api_keys/rate_limits` answers 200 for an inference key with balances and tier, verified by a call. `GET /billing/balance` and `GET /api_keys` need an Admin key (401), and `GET /billing/usage` was retired (410). So an inference key can read its balance, which is enough for an account-usage line; the exact body of `rate_limits` was not recorded and is inferred to be stable.
- (g) Transcription: `/audio/transcriptions` exists as a route (a bare POST answers 400 `model is required`), and `type=all` lists five `asr` models: `nvidia/parakeet-tdt-0.6b-v3`, `openai/whisper-large-v3`, `fal-ai/wizper`, `elevenlabs/scribe-v2`, `stt-xai-v1`. The route exists by a call; a successful transcription was not run and the request format is inferred to be OpenAI-compatible.
- (h) Decisions endpoint: not available. The docs list none and a POST to `/decisions` answers 404 as a model lookup. Venice has a `decision` model type, which is a different thing.
- (i) Tool calling and two system messages: verified by calls on both short-list models with two system messages and `tool_choice: "required"`; both returned one tool call with `finish_reason: "tool_calls"`.
- (j) Streaming: not needed; no call used it.
- (k) xfield: `GET /models` returned 200 with 11 models, verified by a call. The catalog is OpenRouter-shaped. A text model is one whose `architecture.output_modalities` is exactly `["text"]` (six: `qwen-3.8-27b-uncensored`, `deepseek-v4.1-flash-1017-uncensored`, `glm-5.3-uncensored`, `glm-5.3-flash-uncensored`, `kimi-k3.1-pro-uncensored`, `ergo-1.0-cyber`); the rest output `video` or `image`. Chat completions, tool calling, two system messages, the `usage` fields and the no-credit error (expected 402) are `unverified`; no completion request was sent. The check script fills them in once credit exists.

## Decision

A provider is a descriptor: `id`, `label`, `baseUrl`, `keyNames`, `defaultModel`, `shortList`, `extraBody`, `reasoningBudget` and the flags `catalog`, `accountUsage`, `transcription`, `decisionsEndpoint`.

- OpenRouter: base `https://openrouter.ai/api/v1`, no extra body, all four flags true.
- Venice: base `https://api.venice.ai/api/v1`, key `VENICE_API_KEY`, default `deepseek-v4-1-flash-uncensored`, short list that model then `glm-5-3-flash-uncensored`, extra body `{ venice_parameters: { include_venice_system_prompt: false } }`, reasoning budget 600, `catalog` true, `accountUsage` true (balance header and `/api_keys/rate_limits`), `transcription` true (inferred), `decisionsEndpoint` false.
- xfield: base `https://xfield.cloud.brutal.ai/api/v1`, key `XFIELD_API_KEY`, default `qwen-3.8-27b-uncensored`, the six text models as its short list, `catalog` true, the other three flags false until a call proves otherwise, reasoning budget 600 (inferred).

The client posts to `${baseUrl}/chat/completions` with the key only in the `authorization` header, merges `extraBody`, and raises `max_tokens` to the reasoning budget for a reasoning model. A reply's cost is read from `usage.cost` (OpenRouter) or the top-level `cost.usd` (Venice). Keys are settings only: never a repository file, a log line or a saved credential.

## Consequences

An install without `EA_PROVIDER` is unchanged. A provider that lacks a feature says so in plain words instead of failing.

Venice limits, balance and 402/403/429 bodies rest on the docs for now. xfield is unverified apart from its catalog, so its default model and reasoning budget are a best guess until credit exists. The decision is append-only; later findings go in a new record.
