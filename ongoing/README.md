# Ongoing work

The work the system itself tracks for the owner, as one list the assistant can trust more than a summary of old conversation.

## What it holds

One record for each piece of ongoing work, built fresh from saved state each time it is needed and never saved on its own:

| Field | Meaning |
| --- | --- |
| `kind` | goal, loop, schedule, reply (someone waiting on the owner), promise or to-do |
| `status` | running, resting, checking, waiting on the owner, finishing, scheduled or open |
| `startedAt` | when it began, where there is a start |
| `step` | step n of the steps it has now, for a goal or loop |
| `last` | the last failure, or when the owner was last told, for a goal |
| `nextAt` | when it next runs or is next due |
| `id` | the id the goal and reply tools take |

## Where it is used

1. **In each turn.** The goals and loops are listed in the extra context under "Work you are tracking in the background", with a line saying that where the summary of older conversation disagrees with the list, the list is right. Schedules, replies, promises and to-dos already have their own blocks there.
2. **When older conversation is compacted.** The summarizer is told not to record the status of this work. After it writes a summary, the decision model is asked whether the summary disagrees with the list. If it does, the summary is sent back once with the reason, and if the second one disagrees too, the reduced-detail summary is used instead.

## Files

| File | Its one job |
| --- | --- |
| [`ongoing-work.mjs`](ongoing-work.mjs) | The shape of a record, with its kinds and statuses. |
| [`describe-ongoing-work.mjs`](describe-ongoing-work.mjs) | Reads saved state into records and writes them as lines. Reads and sends nothing. |
| [`check-summary-consistency.mjs`](check-summary-consistency.mjs) | Asks the decision model whether a summary disagrees with the list. No answer counts as no disagreement. |

## Tests

```sh
node --test ongoing/ongoing.test.mjs
```

The decision behind this is [008](../docs/decisions/008-tracked-work-outranks-the-summary-of-old-conversation.md).
