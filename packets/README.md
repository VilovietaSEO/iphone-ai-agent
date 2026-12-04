# Context packets

What the assistant reads about the owner and about how to work, and how that text reaches the model. The packets are stored through the memory port in [`memory/`](../memory/README.md); this folder defines them, renders them and learns them.

## What it does

A context packet is one of eight named texts: SOUL, PROACTIVE PREFERENCES, TOOL PREFERENCES, USER, AGENTS, HEARTBEAT, MEMORY and CURRENT PICTURE. Each has a size limit, a list of sections, and a table of who may change it and how (the owner, the learning pass, the hourly check, the nightly tidy-up).

A request is built in one order: the system text, then the packets message, then the earlier conversation, then the newest message.

- The **system text** is a constant. It holds only fixed instructions, so the start of every request is the same and can be cached.
- The **packets message** is the second message. It holds the packets, ordered from the least often changed to the most, then the skill list, the playbooks for connected tools, the durable memory summary when facts exist, and the conversation checkpoint.
- Skill text reaches the model only as a tool result after that prefix.

Packets change in two ways: when the owner asks, and when the assistant reviews conversations. Each packet has its own skill, `packet-<name>`, with its purpose, what belongs in it, and both procedures. Code still enforces the sections, the limits and the editors. The idle learning pass must carry a quote that appears word for word in the owner's own messages for every change; nightly and upkeep edits are limited by the editors table, the per-run and per-day limits and the packet-skill gate.

Nightly upkeep saves eligible lines to [durable memory](../durable-memory/README.md) before removing them from the MEMORY packet. The rendered summary gives the approximate number and earliest date of current facts so the assistant knows when to use `memory_recall`.

## Terms this folder owns

| Term | Meaning |
| --- | --- |
| [`apply-packet-edit.mjs`](apply-packet-edit.mjs) | Applies an add, replace or remove to a packet. |
| [`check-packet-usable.mjs`](check-packet-usable.mjs) | Checks packet size, credentials and editor authority. |
| [`create-packet-store.mjs`](create-packet-store.mjs) | Reads and writes packets and their snapshots through the memory port. |
| [`extra-context.mjs`](extra-context.mjs) | Builds the working context that accompanies the plain prompt. |
| [`lint-packet-line.mjs`](lint-packet-line.mjs) | Checks the length and contents of a proposed packet line. |
| [`normalize-packet-line.mjs`](normalize-packet-line.mjs) | Normalizes whitespace when checking packet lines. |
| [`parse-snapshot.mjs`](parse-snapshot.mjs) | Checks that a saved packet snapshot is usable. |
| [`plain-prompt.mjs`](plain-prompt.mjs) | Builds the plain conversation prompts. |
| [`read-section-lines.mjs`](read-section-lines.mjs) | Reads the list items in a named packet section. |
| Context packet | One of the eight named texts. In code, a packet. |
| System text | The constant instructions at the start of every request. |
| Packets message | The rendered packets, skills, playbooks and compaction summary, sent after the system text. |
| Packet skill | The skill `packet-<name>` that guides changes to one packet. |
| Playbook | A guide for one kind of tool, shown only when that tool is connected. |

## Files

| File | Its one job |
| --- | --- |
| [`packet-registry.mjs`](packet-registry.mjs) | The eight packets: names, titles, sections, limits, starting text and who may change each. |
| [`system-text.mjs`](system-text.mjs) | The constant system text. |
| [`render-packets.mjs`](render-packets.mjs) | Turns the packets, skills, playbooks and checkpoint into the text of the packets message. |
| [`build-context-messages.mjs`](build-context-messages.mjs) | Puts the system text and the packets message in order. |
| [`build-skill-tool-messages.mjs`](build-skill-tool-messages.mjs) | Presents loaded skills as a tool call and its result after the cached prefix. |
| [`filter-available-playbooks.mjs`](filter-available-playbooks.mjs) | Drops the playbooks whose tools are not connected. |
| [`load-packet-skill.mjs`](load-packet-skill.mjs) | Loads the skill that belongs to one packet. |
| [`learn-packets.mjs`](learn-packets.mjs) | Reads finished exchanges and proposes changes to the packets that learn. |
| [`learned-items-schema.mjs`](learned-items-schema.mjs) | The shape of what the model returns when it learns. |
| [`keep-supported-items.mjs`](keep-supported-items.mjs) | Keeps a learned item only when its quote is in the owner's own words and its section is allowed. |
| [`packets.test.mjs`](packets.test.mjs) | Tests. |

## Tests

```sh
node --test packets/packets.test.mjs
```

The folder layout is covered by decision [016](../docs/decisions/016-the-repository-root-holds-only-the-composition-root.md). The context design is covered by decision [013](../docs/decisions/013-the-system-text-never-changes.md).
