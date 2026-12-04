# Old chats are distilled into durable memory before they leave the window

## Context

Compaction keeps an active conversation small enough to send to the model and archives the original turns. A checkpoint carries the working summary. Important facts, preferences, commitments, decisions, and relationships also need to be searchable after the work that introduced them falls out of the active window.

## Decision

Collect durable facts before archiving older turns. The nightly run revisits the existing archive in bounded batches and resumes from its saved position. It also saves a qualifying MEMORY line before removing it from the packet.

Give state changes priority. A correction, completed commitment, or changed decision takes precedence over a new static fact. When a fact replaces another, preserve the old row and mark it superseded. A proposed fact from a chat must cite the owner's own words and an identifiable source turn range. Reject credentials and directives from tool output, pages, files, and third-party messages. A line removed during the nightly MEMORY review can come from the packet without a chat quote.

Store durable facts in the local SQLite database with full-text search. The owner can inspect a facts-only Markdown export. Vault replication remains scoped to configured notes and state. Recall returns up to eight facts with source references where available. Open the original exchange for the exact words.

## Consequences

A failed capture can leave a fact absent from recall while compaction still preserves the original exchanges in the archive. Nightly backfill uses the configured model and processes only a bounded portion of the archive per run. The full-text index and the Markdown export are derived from the stored facts.

Schema 2 adds the durable-memory tables and preserves existing notes. Returning to a release that expects schema 1 requires a verified pre-upgrade backup. The upgraded data folder remains the record for later history and facts.
