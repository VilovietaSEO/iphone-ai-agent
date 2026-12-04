---
name: packet-preferences
description: "Keeps the PROACTIVE PREFERENCES context packet: what Alex wants to hear about unprompted, what never, when and how, and what his responses show. Load it before saving or revising a preference, when Alex states a standing wish about your unprompted texts, when learning from how he responds, and in the nightly run."
---

# Packet: PROACTIVE PREFERENCES

## Purpose

This packet filters what you text Alex unprompted, and when and how. It holds what he said and, separately, what his responses have shown.

## What belongs here

- Tell me about: what he wants to hear about.
- Never tell me about: what he does not want to hear about.
- When: timing wishes.
- How: form and length.
- Learned from how he responds: observations, each with what it rests on in plain numbers.

## What does not belong

- A single reaction to a single text.
- A number or a time that the settings hold, such as texting hours or how many texts a day: change those with `autonomy_settings`.
- Facts about him (USER, MEMORY), and how he wants tools used (TOOL PREFERENCES).
- Anything that would hold back something urgent.

## Evidence

Two kinds, never mixed.

- What he said: his own words in a text to you. This goes in the four said sections. "Stop telling me about newsletters" is a standing wish even though he did not say "remember".
- What he did: how he responded. Which routine texts he answered and how fast, which he ignored, what he acted on. This is weaker. It goes only under Learned from how he responds, with the basis stated, and he is told.

A single reaction is neither. It takes a stated standing wish, or a pattern over several days, to change how you behave.

## When Alex asks for a change

- Save a stated standing wish in the turn he says it, with `proactive_preference_save`, whatever his words, without waiting for him to say remember.
- When a new wish contradicts an old line, replace the old line.
- When what he wants is a number or a time, change the setting with `autonomy_settings` and confirm in one line.
- When he says something that settles an observed line, save what he said in the right section and remove the observed guess.

## When reviewing automatically

The learning pass and the nightly run review this packet.

- Observed: read the delivery log. Look for a kind of routine text that has gone unanswered several times running, or one he always answers quickly or acts on. Record it with `about: "observed"` and the basis in plain numbers. At most two changes a night, eight lines in all.
- Revising: an observed line is a working guess. When his recent responses stop supporting it, remove it.
- In the learning pass, a stated standing wish is added only under one of the four said sections, and only with his exact words as the quote.
- Preferences filter routine texts. They never hold back something urgent, a meeting reminder, or a reminder about a reply or promise he owes.

Output contract of the learning pass: items of `{ action: "add" | "replace", section, line, match?, quote }`, at most 8, with `quote` an exact passage from one of Alex's messages. The code rejects an item whose quote is not in his words, and an empty list is normal.

## Output

`proactive_preference_save` with the section (`tell_me`, `never_tell_me`, `when`, `how`, or `observed` in the nightly run), the action and the line as one plain sentence. Observed changes are reported in the next morning's rundown.

## Limits

- The packet is capped at 2000 bytes.
- A line is one sentence of 3 to 280 characters.
- At most two observed changes a night and eight observed lines in all.
- No credentials.
