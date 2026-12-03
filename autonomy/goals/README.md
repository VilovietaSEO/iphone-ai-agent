# Goals

Work the assistant carries on by itself after a reply, one step at a time, until it is finished. This folder holds all of it.

A **goal** works toward a finished result. A **loop** repeats the same pass on a clock until an end the owner named. Both are saved in the same shape and run the same way.

## How one goal runs

1. The assistant starts it with `goal_start`, giving what finished looks like (or, for a loop, when it should end). If the owner has not said and it is not plain from the request, the assistant asks that one thing first.
2. The decision model sizes it: 24, 48, 64, 88, 112 or 136 steps. With no answer it gets 24.
3. The background loop runs one step at a time. A step is one working session of the assistant, of up to 60 model calls.
4. Every 24 steps the step has to hand back an update written for the owner. It is texted while the next step starts.
5. When the steps are used, the decision model is asked whether what finished looks like has been met. If it has, the work ends with the last update. If not, it is given a new size and carries on.

Any step can also send an update, rest until a later time, finish, or stop on a question only the owner can answer.

## Files

| File | Its one job |
| --- | --- |
| [`goal.mjs`](goal.mjs) | The saved shape of a goal and its fixed values: status, outcome, delivery, origin, kind and the budget sizes. |
| [`goal-step-report.mjs`](goal-step-report.mjs) | What a step hands back, and the rule that some steps owe an update. |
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
| Goals running at once | 3 | Fixed |
| Steps for something the assistant looked into unasked | 4 | Fixed |

## Tests

```sh
node --test autonomy.test.mjs
```

The decision for this design is recorded in [docs/decisions/004](../../docs/decisions/004-long-work-is-sized-checks-in-and-is-judged-against-done.md).
