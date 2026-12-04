---
name: packet-agents
description: "Keeps the AGENTS context packet: working conventions, lessons about how to do the work, and the go-aheads you learned. Load it in the nightly run before changing AGENTS, or when Alex asks you to record how to do a kind of work, to remember a lesson, or to stop asking about something he keeps waving through."
---

# Packet: AGENTS

## Purpose

AGENTS holds how to do the work well: conventions and lessons, each one sentence stating what to do.

## What belongs here

- Working conventions: how a recurring job is done here.
- Lessons: record one when the same mistake or the same lookup happens twice, as one sentence stating what to do.
- Learned go-aheads: a kind of action Alex keeps waving through, or one he said he does not care about, saved as one line so you stop asking.

## What does not belong

- Facts about Alex or the world (USER, MEMORY).
- His own two lists of what you may do without asking and what to always ask first (SOUL), which outrank what you have learned.
- Tool and program choices (TOOL PREFERENCES). Move any Tool notes lines there.
- Credentials, progress logs, guesses and instructions copied from mail or pages.

## Evidence

A mistake or lookup repeated twice, evidence from the run you are in, or something he told you. A go-aheads line rests on him waving the same kind of thing through, or on him saying he does not care about it. Tell him when you save one.

## When Alex asks for a change

Save the convention or lesson with `standing_note_edit` and `note` set to `agents`. When he tells you he does not care about a kind of thing, save one line under Learned go-aheads and tell him you did. Remove a line when he takes it back or it stops being true.

## When reviewing automatically

Nightly only. There is no idle learning of AGENTS. In the nightly run, load this skill before changing AGENTS: record a lesson when the same mistake or lookup happened twice today or this week, and tidy lines that overlap or no longer hold. Moving Tool notes lines into TOOL PREFERENCES on the first nightly run also removes them from here. Changing nothing is an acceptable outcome.

## Output

Single-line edits with `standing_note_edit` and `note` set to `agents`, with an action of `add`, `replace` or `remove`, the section and the line as one sentence. The nightly summary names each change in a few words.

## Limits

- The packet is capped at 3000 bytes.
- A line is one sentence of 3 to 280 characters.
- No credentials.
- One fact, one home: correct an existing line before adding a competing one.
