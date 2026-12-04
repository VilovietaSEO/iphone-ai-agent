# Autonomy

Runs scheduled work and maintains the assistant’s working context.

A schedule defines when work can run. A goal tracks delegated work. The unprompted-text gate controls when a background result may be delivered.

## Files

| File | Its one job |
| --- | --- |
| [`autonomy-state.mjs`](autonomy-state.mjs) | Defines and reads persisted state and settings for autonomous work. |
| [`background-loop.mjs`](background-loop.mjs) | Runs scheduled, upkeep and nightly work. |
| [`create-autonomy.mjs`](create-autonomy.mjs) | Wires autonomous sessions, context packet edits, upkeep, and scheduling. |
| [`create-autonomy.test.mjs`](create-autonomy.test.mjs) | Tests for create autonomy. |
| [`delivery-diagnostics.test.mjs`](delivery-diagnostics.test.mjs) | Covers delivery and suppression decisions for background work. |
| [`on-time.mjs`](on-time.mjs) | Collects the calendar and task information needed for reminders. |
| [`schedules.mjs`](schedules.mjs) | Stores scheduled tasks, finds due work and runs local timers. |
| [`todos.mjs`](todos.mjs) | Records the next steps and context for ongoing work. |
| [`todos.test.mjs`](todos.test.mjs) | Tests for todos. |
| [`unprompted-text-gate.mjs`](unprompted-text-gate.mjs) | Queues, combines, and settles unprompted texts. |
| [`goals/`](goals/README.md) | Creates, advances and settles longer-running goals. |

Decision record [016](../docs/decisions/016-the-repository-root-holds-only-the-composition-root.md).
