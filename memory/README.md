# Memory

Where the assistant keeps its notes, its state and its context packets, and how a copy of them reaches the MCP Scraper vault.

## What it does

With local or replicated notes, the assistant stores context packets and their snapshots, worker state, owner context and the task list in a SQLite database at `<dataDir>/memory/memory.db`. The memory port reads and writes those notes through `memory_get` and `memory_put`. The conversation itself stays in its own files (`transcript.jsonl`, `archive.jsonl`, `checkpoint.json`).

A read-only Markdown copy of the packets and the owner context is written to `<dataDir>/memory/export/`. Editing it changes nothing.

When MCP Scraper and a vault are set, the vault is a background replica fed by an outbox:

- A write touches only the local database and is recorded in the outbox. A text never waits on the vault.
- A background flush sends the newest version of each note, retries on failure, and keeps one entry per note.
- When the local database is empty at start, it is restored from the vault.
- When both sides changed a note, the local version wins and the vault's text is kept in `<dataDir>/memory/conflicts/`. When only the vault changed and nothing is waiting locally, the vault's version is pulled.

What stays in MCP Scraper: mail, calendar, Slack, CRM, connected accounts, web research, semantic memory search, and transcripts and research saved to the vault.

The SQLite database also stores durable facts in every notes mode. The facts stay on this Mac, with a readable copy at `memory/export/durable-memory.md` inside the data folder. The vault outbox copies configured notes and state. See [Durable memory](../durable-memory/README.md) and [upgrade and rollback](../docs/getting-started.md#before-updating-to-0170).

## Choosing a backend

`EA_MEMORY` takes three values.

| Value | Behavior |
| --- | --- |
| `auto` | Local, copied to the vault when MCP Scraper and a vault are set. The default. |
| `local` | Local only. Nothing is copied, so the Mac is the only copy. |
| `scraper` | The vault only. Notes are read from and written to the vault, not the local database. |

Neon, Supabase and other tools are not storage here. They are reached as MCP servers (`mcp_server_add` with a command or an address) or as command-line programs named in `EA_SITE_PROGRAMS`.

## Terms this folder owns

| Term | Meaning |
| --- | --- |
| Memory port | The contract of `memory_get` and `memory_put`, shared by every backend and proved by one contract test. |
| Replica | The vault copy of the notes. |
| Outbox | The record of notes changed locally and not yet sent to the replica. |
| Export | The read-only Markdown copy under `memory/export/`. |

## Files

| File | Its one job |
| --- | --- |
| [`memory-port.mjs`](memory-port.mjs) | The port: tool names, the not-found message, the backend and kind values, and the result shapes. |
| [`read-memory-setting.mjs`](read-memory-setting.mjs) | Reads `EA_MEMORY` and rejects a value that is not allowed. |
| [`choose-memory-backend.mjs`](choose-memory-backend.mjs) | Picks the backend and wires the local database, the replica and the export. |
| [`open-memory-database.mjs`](open-memory-database.mjs) | Opens the local database with private permissions and creates its tables. |
| [`create-sqlite-memory.mjs`](create-sqlite-memory.mjs) | The local backend. |
| [`create-vault-memory.mjs`](create-vault-memory.mjs) | The vault as a backend, through MCP Scraper. |
| [`create-replicated-memory.mjs`](create-replicated-memory.mjs) | The local backend with the outbox and the background flush. |
| [`create-replication-ledger.mjs`](create-replication-ledger.mjs) | The outbox and the recorded replica revisions, kept in the database. |
| [`flush-outbox.mjs`](flush-outbox.mjs) | Sends waiting notes to the replica. |
| [`decide-replica-action.mjs`](decide-replica-action.mjs) | Decides, for one note, whether to push, pull, keep the local version or do nothing. |
| [`reconcile-with-replica.mjs`](reconcile-with-replica.mjs) | Applies those decisions at start and keeps conflicting vault text. |
| [`list-known-memory-paths.mjs`](list-known-memory-paths.mjs) | The paths of every note the assistant owns. |
| [`validate-memory-path.mjs`](validate-memory-path.mjs) | Accepts only well-formed note paths. |
| [`write-note-export.mjs`](write-note-export.mjs) | Writes one note's Markdown copy. |
| [`write-file-atomically.mjs`](write-file-atomically.mjs) | Writes a file so a reader never sees half of it. |
| [`run-memory-port-contract.mjs`](run-memory-port-contract.mjs) | The contract test every backend must pass. |
| [`memory.test.mjs`](memory.test.mjs) | Tests. |

## Tests

```sh
node --test memory/memory.test.mjs
```

The decision behind this design is [014](../docs/decisions/014-the-assistant-uses-the-tools-it-has.md).
