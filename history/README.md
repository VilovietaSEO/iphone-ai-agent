# History

How the assistant looks back through its conversation with the owner. The conversation itself is kept by [`create-transcript.mjs`](create-transcript.mjs).

## What the assistant can do

1. **Find.** `conversation_search` takes a few words and returns up to eight exchanges. Each is an id such as `t412`, a date, a short title taken from the owner's text, a one-line summary of the reply, and the tools used. When a word matched only deep inside a long message, the result also carries a short passage around it.
2. **Open.** `conversation_open` takes an id and a size and returns the exchange with the ones around it, as quoted history. The sizes are `exchange` (just that one), `nearby` (three either side) and `wide` (ten either side). Each result carries an `earlier` and a `later` id, and a `page` of `earlier` or `later` reads on from them.

The assistant is told to start with `exchange` and widen only when it needs more.

## Files

| File | Its one job |
| --- | --- |
| [`create-transcript.mjs`](create-transcript.mjs) | Stores conversation exchanges and commits compaction. |
| [`create-transcript.test.mjs`](create-transcript.test.mjs) | Covers stored conversation, compaction, and replay. |
| [`compaction.mjs`](compaction.mjs) | Builds bounded summaries and redacts credentials in archived text. |
| [`compaction.test.mjs`](compaction.test.mjs) | Covers redaction and compaction behavior. |
| [`history.test.mjs`](history.test.mjs) | Covers reading and summarizing stored history. |
| [`describe-exchange.mjs`](describe-exchange.mjs) | Gives an exchange its id, date, short title and one-line summary, and reads an id back into a sequence number. |
| [`find-exchanges.mjs`](find-exchanges.mjs) | Matches the query's words against titles, then summaries, then the full text, and ranks the result. No model and no embeddings. |
| [`open-exchanges.mjs`](open-exchanges.mjs) | Cuts a window of exchanges around an id within a character budget. |
| [`describe-compaction.mjs`](describe-compaction.mjs) | Writes the compaction note from the stored checkpoint. |
| [`checkpoint-authoring.mjs`](checkpoint-authoring.mjs), [`checkpoint-contract.mjs`](checkpoint-contract.mjs) | The summary of older conversation, and the rules it must follow. |

## The compaction note

When older conversation is compacted, the checkpoint heading carries a note saying when it happened, through which exchange, how many exchanges it covered, that nothing was deleted, how to search and read them, which compaction it is, and whether it has reduced detail. [`describe-compaction.mjs`](describe-compaction.mjs) writes it from what is stored with the checkpoint.

## Limits

| Limit | Value |
| --- | --- |
| Matches returned | 8 |
| Words matched | 8, without filler words, at least half of them must be found |
| One side of one exchange | 1,500 characters |
| One window | 9,000 characters. The exchange asked for is always included. |

## Tests

```sh
node --test history/history.test.mjs history/create-transcript.test.mjs history/compaction.test.mjs
```

The folder layout is covered by decision [016](../docs/decisions/016-the-repository-root-holds-only-the-composition-root.md).

The decisions behind this design are [006](../docs/decisions/006-the-conversation-is-searched-by-short-titles-and-opened-by-window.md) and [007](../docs/decisions/007-compaction-says-it-happened-and-large-reads-ask-twice.md).
