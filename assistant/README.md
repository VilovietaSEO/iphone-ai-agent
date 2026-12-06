# Assistant

Builds the model conversation, offers tools, and returns the answer for delivery.

A turn begins with a request and may span several model calls. The toolbox exposes tools on demand.

## Files

| File | Its one job |
| --- | --- |
| [`build-action-tools.mjs`](build-action-tools.mjs) | Builds the actions that can change connected services. |
| [`build-action-tools.test.mjs`](build-action-tools.test.mjs) | Tests for build action tools. |
| [`create-assistant.mjs`](create-assistant.mjs) | Runs a conversational or scheduled turn through the model and tools. |
| [`create-assistant.test.mjs`](create-assistant.test.mjs) | Tests for create assistant. |
| [`create-large-result-gate.mjs`](create-large-result-gate.mjs) | Budgets the results of long reads. |
| [`create-large-result-gate.test.mjs`](create-large-result-gate.test.mjs) | Tests for create large result gate. |
| [`create-meeting-memory-tools.mjs`](create-meeting-memory-tools.mjs) | Looks up relevant durable facts and their source turns for the meeting being prepared. |
| [`create-toolbox.mjs`](create-toolbox.mjs) | Keeps the discovered tool catalog and exposes selected tools. |
| [`create-toolbox.test.mjs`](create-toolbox.test.mjs) | Tests for create toolbox. |
| [`meeting-prep-memory.test.mjs`](meeting-prep-memory.test.mjs) | Exercises meeting briefs that combine past decisions with current thread evidence. |
| [`owner-name.mjs`](owner-name.mjs) | Uses the owner’s configured name in assistant text. |
| [`reactions.mjs`](reactions.mjs) | Lists the reactions the assistant can request. |
| [`read-zoom-transcript.mjs`](read-zoom-transcript.mjs) | Reads transcript text from a Zoom recording link. |
| [`validate-discovered-arguments.mjs`](validate-discovered-arguments.mjs) | Checks inputs against a discovered tool’s advertised schema. |

Decision record [016](../docs/decisions/016-the-repository-root-holds-only-the-composition-root.md).
