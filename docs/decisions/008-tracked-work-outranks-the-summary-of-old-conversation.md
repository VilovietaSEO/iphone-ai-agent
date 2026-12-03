# 008. Tracked work outranks the summary of old conversation

## Context

Goals, loops, schedules, replies the owner owes, promises and to-dos live in saved state, so compaction cannot delete them. But the summary of older conversation is written by a model and could still say something about that work that is wrong: that a goal is finished when it is running, or that a reply is settled when it is open. The assistant would then have two accounts and no rule for which to believe.

## Decision

The system's own record of tracked work is right wherever the summary differs, and the assistant is told so in two places: the heading of the summary and the block that lists goals and loops.

That block now carries one record for each goal and loop, with its status from a fixed list, when it started, the step it is on out of the steps it has, the last failure or when the owner was last told, and when it next runs. Schedules, replies, promises and to-dos have their own blocks and are not repeated.

When a summary is written, the summarizer is told not to record the status of tracked work. The decision model is then asked one question with the list and the summary: does the summary disagree with the list. A disagreement sends the summary back once with the reason. A second disagreement uses the reduced-detail summary that already exists. No answer from the decision model counts as agreement.

The disagreement is judged by the decision model and not by looking for words such as "finished" or "cancelled".

## Consequences

A wrong summary can no longer stand against the system's own record, and the assistant has a rule for a conflict.

The list is a snapshot from the start of the turn, so work that changes during a turn looks stale until the next one.

The decision model can be wrong either way. A mistaken disagreement costs one retry, and a missed one leaves the summary no worse than it was.

The record is a view and nothing new is stored. Work that is in flight in the conversation itself, and the texts queued behind it, are not in it yet.
