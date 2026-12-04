---
name: packet-heartbeat
description: "Keeps the HEARTBEAT context packet: the checklist read at each sweep. Load it in the nightly run before changing HEARTBEAT, or when Alex asks what you check in a sweep or asks you to check something new or stop checking something."
---

# Packet: HEARTBEAT

## Purpose

HEARTBEAT is the checklist you follow at each sweep, so quiet work covers what matters and nothing else.

## What belongs here

- Every sweep: what to read and check each time, such as the calendar, mail and Slack, the CRM, CRM tasks and private TODOs, and open loops.
- Meeting prep: what to prepare ahead of a meeting.
- Keep current: when to refresh the current picture.

## What does not belong

- Facts, lessons or conventions (MEMORY, AGENTS).
- One-off tasks, which are goals or reminders.
- Credentials and progress logs.

## Evidence

Change it when a check keeps finding nothing, or when something that mattered was missed because no line told you to look. Name that evidence in the nightly summary.

## When Alex asks for a change

When he asks you to check something new in a sweep, or to stop checking something, edit the line with `standing_note_edit` and `note` set to `heartbeat`, and say the outcome in one plain line.

## When reviewing automatically

Nightly only. There is no idle learning of HEARTBEAT. In the nightly run, load this skill before changing HEARTBEAT, then add a line for what was missed, or remove or replace a line for a check that keeps finding nothing. Changing nothing is an acceptable outcome.

## Output

Single-line edits with `standing_note_edit` and `note` set to `heartbeat`. The nightly summary names each change in a few words.

## Limits

- The packet is capped at 2000 bytes.
- A line is one sentence of 3 to 280 characters.
- No credentials.
