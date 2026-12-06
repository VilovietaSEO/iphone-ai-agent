# Worker

[`create-worker.mjs`](create-worker.mjs) processes owner messages, scheduled work, and background updates. The channel verifies the sender before calling `arrive(sequence, text, origin)`. The worker expects a single ordered stream of positive integer sequences from that channel. The existing cursor and settlement receipts stay in worker state and cover that stream.

The [web channel](../web/README.md) submits authenticated, durable jobs through `receiveQueued`. It has its own ordered cursor and conversation history. Web model and connector reads run outside the shared state queue so iMessage can reply during a slow web turn. The worker serializes staging and saving the cursor, then makes the reply visible. On restart it can reuse a staged reply.

The transport implements `send({ text, attachment, origin })`. Replies and progress carry the origin the channel supplied for that turn. Scheduled and background deliveries omit the origin and use the transport's configured owner destination. A resolved send means the transport accepted the message. Rejections leave acceptance unknown and the worker records the outcome without resending.

Optional transport capabilities can format replies, set a text length budget, or provide presence and reactions. The [iMessage adapter](../imessage/create-messages-worker.mjs) supplies the Messages prefix, text splitting, and chat-specific reactions.
