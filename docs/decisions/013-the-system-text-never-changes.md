# 013. The system text never changes

## Context

The system message was rebuilt from the owner's notes, the skill list and the tool playbooks. It was rebuilt at startup, twice in the nightly run, on a restore and on a refresh, and the plain path rebuilt it for every message by matching words in the owner's text. The compaction checkpoint was appended to it as well. The leading bytes of a request therefore differed from one request to the next, which defeats provider prompt caching and mixes fixed rules with data. A note edit also took two steps: it showed in the tail first and joined the system text only at the next edition.

One concept had several names in the code: standing note, note, standing context, compiled text, edition and blocks. The owner calls them context packets and playbooks.

## Decision

The system text is a constant. It holds only fixed instructions: who the assistant is, the hard limits, how it works, how it texts, when to text unprompted, and how to read its context. Nothing that varies is in it: no packet content, skill name, playbook, checkpoint, date or connection status.

Everything that varies is a context packet, rendered into a second message that follows the system text. That message also holds the skill list, the tool playbooks and the compacted conversation. Packets are ordered by volatility, least volatile first (soul, preferences, tools, user, agents, heartbeat, memory, picture), so a change invalidates the smallest suffix of the prompt. No clock, build time or counter appears in either message; the time lives in the tail of the newest message.

The packets message is sent with the role `system`, as a second system message. If a model or provider rejects it or loses tool calling, one constant changes the role to `user`, and the cache proof decides it with evidence.

Packets change in two ways only: when the owner asks, and when the assistant reviews conversations on its own (the idle learning pass, the nightly run and the sweep). Each packet has its own update skill, `packet-<name>`, holding its purpose, what belongs and does not, the evidence rules and both procedures. A nightly edit to a packet is refused until that packet's skill is loaded.

The evidence rule stays in code. Every change the idle learning pass makes needs a `quote` that appears verbatim in the owner's own words, and the code rejects it otherwise. The nightly and upkeep edits are limited by the editors table, the per-run and per-day limits and the packet-skill gate, which refuses an edit until that packet's skill is loaded. The allowed sections, the edit limits and the editors table are enforced by code. Skills guide the work; they do not grant permission.

Skill text reaches the model only as a tool result appended after the cached prefix, whether the model asked for it or the runtime started it. It is never in the system text, the packets message or the newest user message.

Public names keep "standing note": the tools `standing_note_edit`, `standing_notes_restore`, `refresh_standing_context`, `proactive_preference_save` and `user_profile_save`, the `note` argument, and the vault paths `executive-text/standing/<name>`. Internal identifiers say "packet" where they said "note", "playbook" where they said "block", and no "edition" remains. The rename map is the one in the task `rename-to-packets`: `standingNoteSpecs` to `contextPacketSpecs`, `noteNames` to `packetNames`, `editableNotes` to `editablePacketNames`, `standingStore` to `createPacketStore`, `noteEdit` to `packetEditSchema`, and `blocks` to `playbooks`.

The glossary is the canonical vocabulary. A context packet (code: packet) is one of the eight named texts about the owner and how to work for him. The system text is the constant instructions. The packets message is the rendered text of all packets, skills, playbooks and checkpoint. A packet skill is `packet-<name>`. A playbook is a per-tool guide in the packets message.

The code is plain JavaScript with `zod`. Structures are `zod` schemas and frozen value sets, interfaces are documented port objects with a shared contract test, and classes are the repository's `create*` factories holding state in closures.

## Consequences

The first bytes of every request are identical, so providers can cache the system text, and a packet change costs only the suffix after it.

A packet edit is live on the next message. There is no edition and no block of changes since the packets were built; the change log stays readable through `self_status`.

The tool names and the `note` argument still say "note" while the code says "packet". Renaming the public names is a breaking change left to a release that already changes the tool list.

A skill loaded in one turn is not carried into later turns, so it is loaded again where it is needed. That costs one tool result per use and keeps the prefix stable.

Skills with a `tools:` list still add tool definitions during a turn, which can invalidate the cache after that point. This is measured before it is changed.
