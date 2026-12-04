# 014. The assistant uses the tools it has

## Context

MCP Scraper was required. The assistant refused to start without `MCP_SCRAPER_API_KEY` and `EA_STATE_VAULT`, and the vault was the only copy of its identity, preferences, memory, worker state and snapshots. A lost or unreachable vault lost or blocked all of it. The vault was also on the path of every text: the worker loaded and saved its state, an up-to-85,000-byte note, through the network several times per message.

The assistant also reached only the tools MCP Scraper offered, though a Mac has remote and local MCP servers and command-line programs such as `neonctl` and `supabase`.

## Decision

MCP Scraper is recommended, not required. It keeps what it does uniquely: CRM, mail, calendar, Slack and other connected accounts, semantic memory search, and transcripts and research saved to the vault, which stays the default for those. Without it connected, its tools are not offered and its playbooks are not in the packets.

Storage is local first. Everything the assistant reads and writes on every message lives in a SQLite database at `<dataDir>/memory/memory.db`, read and written through one memory port, the contract of `memory_get` and `memory_put`. That is the context packets and their snapshots, the worker state, the owner context and the task list. Conversation history and tool history stay in their existing local files, `transcript.jsonl`, `archive.jsonl` and `checkpoint.json`.

The vault, or a Neon or Supabase Postgres database, is a replica fed by an outbox. A write touches only the local database and is recorded in the outbox. A background flush pushes the newest version of each note with its recorded base revision, retries on failure and coalesces per note. A text never waits on the replica, and an outage never stops a text. An empty local database is restored from the replica on startup, which is also how an existing install upgrades.

The conflict rule: when the replica and the local database both changed, the local version wins and the replica's text is kept under `conflicts/` for review. When only the replica changed and nothing is pending locally, its version is pulled at startup. The two revision spaces are never made equal; the replica's revision of each note is recorded separately and used only as the base revision when pushing.

`EA_MEMORY` selects the backend: `auto` (local, replicated to the vault when MCP Scraper and a vault are configured), `local` (never replicate), `scraper` (the vault only, the old behavior) or `postgres` (local, replicated to Postgres).

A readable Markdown copy of the packets and the owner context is exported under `<dataDir>/memory/export/`. It is read-only; editing it changes nothing. The file tools cannot read `<dataDir>` because it is a protected folder (`protectedFolders`), so the assistant reaches history through `conversation_search` and `conversation_open`, not through file paths, and the owner opens the export files himself.

Tools come from what the system has. A remote MCP server is connected as before. A server that runs on this Mac is connected as a stdio server, started from a `command` and `args` given to `mcp_server_add` as an alternative to a `url`, with the owner's approval and no shell. A command-line program named in `EA_SITE_PROGRAMS`, such as `neonctl` or `supabase`, runs through `site_command` with no project.

The data folder and its database are created with mode `0o700` and its files with `0o600`, because they hold personal information. Note contents are never logged.

## Consequences

A text no longer waits on the network for its state, and the assistant runs with no MCP Scraper at all.

The local database is the only copy until the first replica push succeeds. With `EA_MEMORY=local` it stays the only copy, and the owner is responsible for backing up the Mac.

A note edited in the vault while text is pending locally loses to the local version, and the vault's text must be read from `conflicts/` to be recovered.

A stdio server runs code as this Mac's user. The risk is stated once in the documentation and each connection needs the owner's approval.

Semantic memory search, CRM and the other connected accounts are unavailable without MCP Scraper, and the assistant says so plainly instead of offering tools that cannot work.
