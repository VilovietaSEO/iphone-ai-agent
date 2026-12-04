# Permission

Decides whether a proposed action needs the owner’s go-ahead.

A judgment records the model’s decision. A go-ahead applies that decision to the action under consideration.

## Files

| File | Its one job |
| --- | --- |
| [`create-choice-judge.mjs`](create-choice-judge.mjs) | Asks the configured model to choose the permission outcome. |
| [`create-choice-judge.test.mjs`](create-choice-judge.test.mjs) | Tests for create choice judge. |
| [`create-go-ahead.mjs`](create-go-ahead.mjs) | Decides whether an action may go ahead with the available approval. |
| [`create-judge.mjs`](create-judge.mjs) | Forms permission questions and reads the model’s judgments. |
| [`create-judge.test.mjs`](create-judge.test.mjs) | Tests for create judge. |

Decision record [016](../docs/decisions/016-the-repository-root-holds-only-the-composition-root.md).
