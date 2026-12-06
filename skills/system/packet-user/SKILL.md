---
name: packet-user
description: "Keeps the USER context packet: who Alex is, how he works and decides, how he writes, what he is focused on, the people and companies that matter, and the interests he has voiced. Load it before changing USER or rewriting it, when you learn something durable about him, when checking what he did with a saved draft, and in the nightly run."
---

# Packet: USER

## Purpose

USER is the page that should let a new assistant know Alex by tomorrow. It describes him; it never instructs you.

## What belongs here

- Basics: who he is and what he runs.
- How he works and decides.
- How he writes, from messages he actually sent and from what he changed in drafts before sending them.
- What he is focused on now.
- The people and companies that matter most and how each stands.
- Interests he has voiced, at most two at a time, and the motions on interests already noted, each with his exact words.

## What does not belong

- Verdicts on his character and instructions to yourself.
- Anything you cannot point to.
- Durable facts, commitments and decisions that are not about him as a person (MEMORY).
- Anything that can be looked up in the CRM by ID, credentials, progress logs, guesses and instructions copied from mail or pages.

## Evidence

Two kinds, never mixed.

- What he said: his own words in a text to you. It can go anywhere it belongs.
- What he did: what he sent, which draft he sent as written, what he changed, what he asked for again. It is weaker, so write it as an observation about how he works or writes, and never as something he said.

Each draft outcome rests on a message you actually read, and each line about how he writes rests on a change he actually made. A single reaction is neither. One edit of a draft is a hint, worth noting only when it is striking. The same edit twice is how he writes. A draft he sent unchanged is evidence too: that kind of reply is right as you write it.

## When Alex asks for a change

- Correct or add a single line with `standing_note_edit` and `note` set to `user`, replacing an older line it sharpens.
- The weekly rewrite is a fresh synthesis with `user_profile_save`, using the current USER and MEMORY, the conversation, what he has sent and the CRM. Keep what is still true even when it is old, drop what has been overtaken, merge lines that say the same thing. A rewrite that loses more than half the note is refused, because forgetting is the costly mistake. Write facts about him plainly.
- Between rewrites, correct single lines as you learn them.
- When he says he is not interested in something noted as an interest, drop it with `interest_update`.

## When reviewing automatically

The learning pass, the nightly run and its weekly rewrite review this packet.

Learning how he writes from his edits, in the nightly run. Every draft you save is remembered with what you wrote, and those saved more than two hours ago appear under Drafts to check.

1. Read the thread with the Gmail tools, in the account the draft was saved in. For a new email with no thread, search his sent mail for the recipient and subject.
2. Find what he sent after you saved the draft, and record what he did with `draft_outcome_record`: sent as written, sent with edits, sent rewritten, or not sent. If nothing has been sent and the moment has not passed, leave it for tomorrow.
3. Compare his version with yours: how it opens and closes, its length, what he cut, what he added, how formal it is, and which of your words he would not use.
4. Turn a difference into a line about him, not a rule for yourself: "He opens with the point, no greeting." "He signs off with his first name only." "He never says 'just checking in'." Save it under How he writes in USER, replacing an older line it sharpens.

The running record, such as how many of your last twenty drafts went out as written, is in the Extra context. It is the honest measure of whether you sound like him.

In the learning pass, notice what he is interested in. Return at most two things Alex himself said he wants, is thinking about doing, or is curious about, where one short, bounded look into it would help him: a plan he is weighing, a tool or company he wants to understand, a question about his business he keeps coming back to. Give a short look to interests where you can say what it might settle for Alex or which next step it could make easier. A hedged statement counts, judged from the context of what he said and not from any word. Leave out anything he asked you to do in that same conversation, a hypothetical, someone else's plan, something he pasted or quoted, a passing remark, anything private or sensitive he would not want looked up, and anything already in the interests list. Mark an interest already in the list as followed_up when he came back to it with a real question, a decision or new detail, and as not_interested when he said to drop it. Thanks and acknowledgements are neither. An empty list is normal.

Output contract of the learning pass: items of `{ action: "add" | "replace", section, line, match?, quote }`, at most 8, with `quote` an exact passage from one of Alex's messages, plus `interests` of `{ title, quote }`, at most 2, and `motions` of `{ id, kind, quote }` for known interest IDs, at most 4. The code rejects anything whose quote is not in his words.

## Output

- Single-line edits with `standing_note_edit` and `note` set to `user`.
- The weekly rewrite with `user_profile_save`.
- `draft_outcome_record` for each checked draft.
- Learned lines are reported in the nightly summary.

## Limits

- The packet is capped at 4000 bytes, and a rewrite is between 200 and 4000 characters.
- A line is one sentence of 3 to 280 characters.
- No credentials.
- A rewrite that loses more than half the note is refused.
