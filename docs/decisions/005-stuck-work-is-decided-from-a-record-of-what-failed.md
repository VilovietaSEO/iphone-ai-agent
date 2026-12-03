# 005. Stuck work is decided from a record of what failed, and slow things are waited on without steps

## Context

When a background step failed, the error was discarded and only a count was kept. After 12 failures the owner got a fixed sentence and the assistant's raw working notes, with nothing about what had been tried or why it failed. There was no way to do anything but stop.

Separately, the assistant had no way to come back to something slow it had started, such as an audit that takes twenty minutes, except by spending model steps to look again and again.

## Decision

Each failed step leaves a record: the time, the step, a reason from a fixed list, and the error's own words when they hold no credential. When a goal runs out of tries, the decision model is shown what was asked, where the work stands and that record, and chooses one of five things: wait, take another route, send what exists, ask the owner, or stop. The decision model picks the kind of recovery and the assistant does the work of it; the decision model never invents the alternative. Stopping sends a text built from the record: how many tries, over how long, and the last failure.

A goal recovers at most three times, and a last step that itself fails ends the work. With no answer from the decision model the goal stops, as it did before.

A goal can start later, and a goal or step can wait for something by naming a read-only tool to call on a timer. The decision model judges each result as happened, not yet or failed. A check uses no steps. A wait that runs out of checks goes to the same decision as failed tries.

The assistant has no door that outside services can reach, and this decision does not add one. Waiting is a timer and a cheap check, not a subscription.

## Consequences

The owner hears why work stopped, and work that can be saved another way is no longer abandoned.

A slow job costs one tool call and one decision per check instead of a model run. The tool's result is shown to the decision model as information; it is not put in front of the assistant, which reads the result itself through the usual path before acting.

Only tools labelled read-only can be used for a wait. A service that does not label its status tool that way cannot be waited on, and the assistant falls back to looking for itself.

The counts (12 failures, 72 checks, 3 recoveries) are fixed in code.
