---
name: packet-picture
description: "Keeps the CURRENT PICTURE context packet: who is who, this week, open loops and active work, rebuilt as a whole. Load it before rebuilding the picture in a sweep, an upkeep run or the nightly run. It is never edited by hand."
---

# Packet: CURRENT PICTURE

## Purpose

CURRENT PICTURE is the working snapshot of Alex's week: it lets the next message start from what is going on without a lookup.

## What belongs here

- Who's who: the people and organizations in play and how each stands.
- This week: what is happening and due.
- Open loops: who owes Alex a reply, who is waiting on him, and what is promised.
- Active work: goals and tasks in progress.

## What does not belong

- Durable facts, preferences and decisions (MEMORY) or who he is (USER).
- Instructions, credentials and progress logs.
- Anything you cannot trace to a read, a record or what he said.

## Evidence

Everything in the picture is a fact about the world with a source from a read in this run, the CRM, the calendar, or his own words. The live work block in the Extra context wins when the two disagree.

## When Alex asks for a change

It is not hand-edited, by anyone. When he says something is wrong in it, fix the cause in the next rebuild, and tell him it will be right then.

## When reviewing automatically

Sweeps, upkeep runs and the nightly run rebuild it as a whole when something material changed. Gather the calendar, mail and Slack, the CRM, TODOs, replies and promises, and goals, then write the full picture again. Drop what has been overtaken.

## Output

The complete picture with `save_current_picture`, with the four sections Who's who, This week, Open loops and Active work. Each line is a fact about the world, never an instruction.

## Limits

- The packet is capped at 8000 bytes, and the markdown is between 40 and 8000 characters.
- Only the sweep, upkeep and nightly runs rewrite it, and only as a whole.
- No credentials.
- Writing a line as an instruction is refused.
