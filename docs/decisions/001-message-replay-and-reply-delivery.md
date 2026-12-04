# 001. Message replay and reply delivery

## Context

While the assistant works on one owner iMessage, another message can queue separately and a later stop can cancel the active turn. The worker needs to remember which rows it handled while leaving unfinished work eligible after restart. Memory and the local Messages process acknowledge their work separately.

## Decision

The durable cursor is the exclusive lower bound for replay. The watcher resumes after it. A row above that cursor can also be settled individually through the bounded `settledOwnerRows` list. The worker advances the cursor only as far as intake has offered rows and keeps it below the earliest unresolved owner row. It drops individual receipts once the cursor covers them. If chat verification is unavailable, intake stops and leaves the affected row eligible on restart. Later rows cannot advance settlement past that gap.

A stop that cancels an active turn settles that turn, the follow-ups it absorbed, and the stop itself. An earlier independently queued row remains eligible. If the watcher replays the settled stop while that older row is running, the worker filters out the stop before it reaches judgment or cancels work.

Before sending a conversational turn’s final text or attachment reply, the worker requires confirmation of the revision-checked save that claims the owner row and records the updated state with a pending delivery receipt. For a multipart reply, dispatch stops at the first unconfirmed part and records the accepted prefix if it can persist the receipt. Explicit publication, preference, and Gmail commands save owner-row settlement before sending their direct replies, which use a separate path from the conversational pending receipt. Progress acknowledgments and tapbacks also use separate paths. `accepted` means the local Messages process acknowledged the send. Recipient delivery and read status are outside that acknowledgment.

## Consequences

After restart, unfinished owner rows can run again. A confirmed claim suppresses automatic replay of that owner's request even if the final reply was never dispatched, Messages acceptance was unknown or partial, or saving the delivery receipt was unconfirmed. If delivery is uncertain, check the Messages conversation for the text or attachment before requesting a replacement reply. For a command that makes changes in another service, check its result there before repeating the command.

The [worker regression tests](../../assistant/create-assistant.test.mjs) cover the independent pending row, the settled stop, multipart delivery, and an unconfirmed receipt save. The [CLI restart tests](../../main.e2e.test.mjs) cover replay after restart, an outage during sparse replay, and a shutdown during an unconfirmed send. These are offline fixtures with injected responses and an emulated Messages executable. Real recipient delivery remains unverified.
