# 004. Long work is sized, checks in, and is judged against what done looks like

## Context

Work the assistant carried on in the background was given 24 steps. When they ran out it stopped and sent a fixed sentence followed by its own working notes. An owner who asked for something ongoing got a dead stop and a text that read like a log. A missing sign-in that blocked the result was reported only at the end. The limit was a number in the code that nobody could change by text.

The code for a goal was also spread over four large files, so a change to how long work behaves meant editing all of them.

## Decision

A goal is sized once, before it starts, by the decision model: 24, 48, 64, 88, 112 or 136 steps. The decision model is asked again only when those steps are used, and then the question is whether what finished looks like has been met. If it has, the work ends. If not, it is sized again and carries on. With no answer from the decision model, a goal gets 24 steps and is taken not to be met, because the assistant's own report said work remained.

Every 24 steps, and on the last step of a size, the step must hand back an update written for the owner. The update is texted and the work carries on; the owner does nothing. Any step may also send an update, which is how a problem reaches the owner on the first step.

What finished looks like is the thing the work is judged against, so it has to be known at the start. The assistant asks for it only when the owner has not said and it is not plain from the request. A loop is the same thing with an interval and an end.

Background work is capped at 144 steps a day across all goals. That cap and the steps between updates are settings the owner changes by text. Work the assistant started unasked keeps its four-step limit.

The goal code moved to [`autonomy/goals`](../../autonomy/goals), one job per file, with status and outcome values defined once.

## Consequences

Long work no longer stops for want of steps. The decision model is called at the start and at the end of each size, not on every step, so the cost of judging is small next to the work.

Work that is never judged met runs until the owner stops it, bounded by the daily cap. The update every 24 steps is how the owner sees that it is still running.

A step is up to 60 model calls, so the largest size is a large job. The sizes are a fixed list in one place and are not yet a setting.

The decision model can disagree with the assistant: the step reported that work remained and the judgment says it is met. The judgment wins, and the owner gets the update the step wrote, which says what remained.
