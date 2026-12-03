# 007. Compaction says it happened, and a large read asks twice

## Context

When older conversation was compacted, the assistant was told only that a checkpoint of older turns existed. It was not told when, how much, or that nothing was deleted, so it could not tell that the full text was still there to search and read. Separately, a tool result over a fixed size was refused outright with "Result withheld or too large", with no way to say that it was wanted anyway.

## Decision

The checkpoint heading carries a compaction note: when the compaction happened, through which exchange, how many exchanges it covered, that nothing was deleted, how to search and read them (`conversation_search`, `conversation_open`, with an example id), which compaction this is, and whether it has reduced detail. The time, the count of compactions and the count of exchanges are stored with the checkpoint. The ids and the two tools are the link to the stored text; no file path is put in front of the assistant.

A tool result over the usual size is not loaded the first time. The assistant is told its size and approximate tokens and shown the first 500 characters, and is told to narrow the request or repeat exactly the same call. The repeat loads it, up to four times the usual size. Above that, it is refused with its size. The usual size is unchanged.

## Consequences

The assistant knows a compaction happened, is told how to reach everything that was compacted, and treats a reduced-detail summary with more care.

A large read costs one extra call when it really is wanted. The guard is a prompt to think, not a prohibition, and the repeat is the override. A result between the usual size and four times it can still use a large share of the context, and the existing rule that drops the oldest tool results first still applies.

Only read tools that go through the assistant's size check are covered. Local file reads are already paged and refuse files over 5 MB, and that is unchanged.
