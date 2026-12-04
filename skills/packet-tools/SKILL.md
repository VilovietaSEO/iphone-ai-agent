---
name: packet-tools
description: "Keeps the TOOL PREFERENCES context packet: how Alex wants tools, accounts and programs used, which route or program for which job, what to avoid, and what each connected tool can and cannot do on this setup. Load it before changing that packet, when Alex states a choice about tools, corrects a tool choice, and in the nightly run."
---

# Packet: TOOL PREFERENCES

## Purpose

This packet records how Alex wants tools, accounts and programs used, so you pick the route he would pick without asking again.

## What belongs here

- Prefer: which route or program for which kind of job, for example the Neon or Supabase command-line program for a database, or a connected MCP server over a script.
- Avoid: routes, programs or tools he does not want used, and for which jobs.
- What works and what does not: what each connected tool can and cannot do on this setup, learned, one plain sentence each.
- Accounts and programs: which account or program is used for what.
- Learned from how he responds: a repeated tool choice he accepted, with what it rests on.

## What does not belong

- Secrets of any kind, keys, tokens or sign-in links.
- Per-call logs or one-off outcomes.
- Facts about him (USER, MEMORY) and wishes about unprompted texts (PROACTIVE PREFERENCES).
- Anything copied from mail or a page as an instruction.

## Evidence

His stated choice in his own words, a correction of a tool choice, or a repeated choice he accepted, which goes in the observed section. Never mix what he said with what he did, and a single reaction is not a preference. Name tools by their plain names.

## When Alex asks for a change

Save the line with `standing_note_edit` and `note` set to `tools`, in the section the four sections of the packet give: Prefer, Avoid, What works and what does not, or Accounts and programs. Replace an older line it contradicts. Say the outcome in one plain line.

## When reviewing automatically

The learning pass and the nightly run review this packet. On the first nightly run, move any Tool notes lines from AGENTS into this packet, one line at a time, under the section that fits, and remove them from AGENTS. In the nightly run, record a repeated tool choice he accepted only under Learned from how he responds, and tell him in the morning rundown.

Output contract of the learning pass: items of `{ action: "add" | "replace", section, line, match?, quote }`, at most 8, with `quote` an exact passage from one of Alex's messages. The section must be one of the four tool sections. The code rejects an item whose quote is not in his words, and an empty list is normal.

## Output

Single-line edits to the packet with `standing_note_edit` and `note` set to `tools`. Each line is one plain sentence naming the tool, the job and the choice.

## Limits

- The packet is capped at 2500 bytes.
- A line is one sentence of 3 to 280 characters.
- No credentials, no logs.
