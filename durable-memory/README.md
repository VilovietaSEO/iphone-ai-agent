# Durable memory

The assistant keeps source-backed facts from older conversations in its local memory database. Ask it to search those facts with `memory_recall` and to open the original exchange with `conversation_open`.

## What it does

Before older chat exchanges leave the active transcript, the assistant looks for supported facts, preferences, commitments, decisions, and relationships. Nightly upkeep searches older archived exchanges in batches and keeps MEMORY lines before it removes them from the packet. The transcript retains the original exchanges. A fact saved from a chat carries its source turn range. A fact moved from the packet can have no chat turn range.

`memory_recall` searches the fact text and its evidence with SQLite full-text search. Results include fact text, date, and recorded source turn references. The assistant opens original exchanges through `conversation_open` when it needs the owner's exact words.

Durable facts are stored in schema 2 of `memory/memory.db` in the data folder. Vault replication covers notes and state. The owner-only Markdown export at `memory/export/durable-memory.md` contains the saved facts and omits evidence quotes.

## Terms

| Term | Meaning |
| --- | --- |
| Durable fact | A saved fact, preference, commitment, decision, or relationship. |
| Distillation | A bounded model call that proposes facts and supporting words from selected exchanges. |
| Recall | A full-text search of saved facts that returns at most eight matches. |
| Backfill | Nightly processing of historical exchanges from a saved position. |
| Superseded fact | An older record replaced by a newer fact and hidden from ordinary recall. |

## Files

| File | Its one job |
| --- | --- |
| [`durable-memory-schema.mjs`](durable-memory-schema.mjs) | Defines fact fields and the model response boundary. |
| [`create-durable-memory.mjs`](create-durable-memory.mjs) | Connects the store, export, compaction, and backfill to the worker. |
| [`create-durable-store.mjs`](create-durable-store.mjs) | Stores facts, runs recall searches, and records backfill progress. |
| [`keep-supported-facts.mjs`](keep-supported-facts.mjs) | Keeps evidence-backed facts and rejects duplicates or disallowed content. |
| [`distill-durable-facts.mjs`](distill-durable-facts.mjs) | Runs the distillation call and saves the supported result. |
| [`check-durable-text.mjs`](check-durable-text.mjs) | Checks fact and evidence text for credential patterns. |
| [`create-durable-export.mjs`](create-durable-export.mjs) | Writes the owner-only facts-only Markdown copy. |
| [`demote-packet-line.mjs`](demote-packet-line.mjs) | Saves a nightly MEMORY line before removal. |
| [`migrate-durable-memory.mjs`](migrate-durable-memory.mjs) | Adds the fact tables, search index, and progress metadata. |
| [`owner-evidence-text.mjs`](owner-evidence-text.mjs) | Extracts the owner's words for fact evidence. |
| [`normalize-fact.mjs`](normalize-fact.mjs) | Normalizes text for comparison and recall. |
| [`backfill-durable-memory.mjs`](backfill-durable-memory.mjs) | Searches older exchanges in bounded batches and advances the saved position. |
| [`create-recall-tool.mjs`](create-recall-tool.mjs) | Exposes bounded recall with turn references. |
| [`durable-memory.test.mjs`](durable-memory.test.mjs) | Verifies storing, searching, validating, and backfilling facts. |

Decision record: [017](../docs/decisions/017-old-chats-are-distilled-into-durable-memory-before-they-leave-the-window.md).
