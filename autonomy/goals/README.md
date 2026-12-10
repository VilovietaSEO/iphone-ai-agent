# Goals

Work the assistant carries on by itself after a reply, one step at a time, until it is finished. This folder holds all of it.

A **goal** works toward a finished result. A **loop** repeats the same pass on a clock until an end the owner named. Both are saved in the same shape and run the same way.

The default local worker stores each goal as a separate record in SQLite. Its first state save after an upgrade moves existing goals into those records in the same transaction as the worker state. Each goal keeps its own progress and next eligible time.

## How one goal runs

1. The assistant starts it with `goal_start`, giving what finished looks like (or, for a loop, when it should end). If the owner has not said and it is not plain from the request, the assistant asks that one thing first.
2. The decision model sizes it: 24, 48, 64, 88, 112 or 136 steps. With no answer it gets 24.
3. The background loop picks the oldest ready goal for each step. Waiting goals keep their places and wake times while ready goals advance. A step is one working session of the assistant, of up to 60 model calls.
4. Every 24 steps the step has to hand back an update written for the owner. It is texted while the next step starts.
5. When the steps are used, the decision model is asked whether what finished looks like has been met. If it has, the work ends with the last update. If not, it is given a new size and carries on.

Any step can also send an update, rest until a later time, finish, or stop on a question only the owner can answer.

## Waiting on something slow

A goal can start later (`startAfterMinutes`), and a goal or a step can wait for something (`waitFor`): a read-only tool to call, how often, and what it is waiting for in plain words. The tool is called on a timer and the decision model judges the result: happened, not yet, or failed. A check uses no steps and no model run. The assistant is woken only when it has happened or failed, and reads the result itself before acting on it. A tool that is not read-only is never called this way.

## When it is stuck

A step that fails leaves a record: when, at which step, why, and the error's own words when they hold no credential. After 12 failed steps in a row, or 72 checks of a wait that never ended, the decision model is shown that record and chooses what happens next:

| Choice | What happens |
| --- | --- |
| Wait | The work rests for two hours, then four, then six, and tries again. |
| Another route | The failed way is marked closed in the notes and the next step has to reach the result differently. |
| Send what exists | One last step hands over what was made and says what is missing. |
| Ask him | One last step asks the owner the one thing only they can unblock. |
| Stop | The owner is told how many tries were made, over how long, and what the last failure was. |

A goal recovers at most three times. With no answer from the decision model it stops.

## Files

| File | Its one job |
| --- | --- |
| [`goal.mjs`](goal.mjs) | The saved shape of a goal and its fixed values: status, outcome, delivery, origin, kind and the budget sizes. |
| [`goal-step-report.mjs`](goal-step-report.mjs) | What a step hands back, and the rule that some steps owe an update. |
| [`goal-wait.mjs`](goal-wait.mjs) | The shape of a wait and its three verdicts. |
| [`check-goal-wait.mjs`](check-goal-wait.mjs) | Calls the read-only tool and asks the decision model whether the wait is over. |
| [`step-failure.mjs`](step-failure.mjs) | The record of one failed try: its reasons, its plain words, and how an error becomes one. |
| [`decide-stuck-goal.mjs`](decide-stuck-goal.mjs) | Shows the decision model the failed tries and asks what to do next. |
| [`recover-stuck-goal.mjs`](recover-stuck-goal.mjs) | Applies that choice to the goal, or ends it with a text built from the record. Reads and sends nothing. |
| [`queue-goal-result.mjs`](queue-goal-result.mjs) | Marks a goal as ended with the text the owner gets. |
| [`goal-pace.mjs`](goal-pace.mjs) | Decides, from a goal and the settings, whether a check-in is due, whether the steps or the day are used up, and when the next step may run. Reads and sends nothing. |
| [`assign-goal-budget.mjs`](assign-goal-budget.mjs) | Asks the decision model how many steps to give. |
| [`check-goal-done.mjs`](check-goal-done.mjs) | Asks the decision model whether what finished looks like has been met. |
| [`describe-goal-for-judge.mjs`](describe-goal-for-judge.mjs) | The words both of those questions are asked with. |
| [`start-goal.mjs`](start-goal.mjs) | The `goal_start` tool. |
| [`update-goal.mjs`](update-goal.mjs) | The `goal_update` tool: cancel, resume or amend. |
| [`run-goal-step.mjs`](run-goal-step.mjs) | Runs one step and saves what came of it. |
| [`settle-goal-step.mjs`](settle-goal-step.mjs) | Turns a step's report into the goal's next state. Reads and sends nothing. |
| [`deliver-goal-texts.mjs`](deliver-goal-texts.mjs) | Sends updates and results to the owner, once each, inside the hours texts are allowed. |
| [`describe-goal-step.mjs`](describe-goal-step.mjs) | The wording a step is given. |
| [`goal-work-file.mjs`](goal-work-file.mjs) | The file where a goal keeps its results between steps, and the two tools that read and add to it. |

## Numbers

| Number | Value | Changed by |
| --- | --- | --- |
| Steps between updates | 24 | The owner, by text, for one goal or all of them |
| Steps of background work a day | 144 | The owner, by text |
| Failed steps in a row before the stuck decision | 12 | Fixed |
| Checks of one wait before the stuck decision | 72 | Fixed |
| Recoveries for one goal | 3 | Fixed |
| Steps for something the assistant looked into unasked | 4 | Fixed |

## Tests

```sh
node --test autonomy/create-autonomy.test.mjs
```

The decisions behind this design are recorded in [004](../../docs/decisions/004-long-work-is-sized-checks-in-and-is-judged-against-done.md) and [005](../../docs/decisions/005-stuck-work-is-decided-from-a-record-of-what-failed.md).
