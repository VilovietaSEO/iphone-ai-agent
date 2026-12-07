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
| [`permission-router.mjs`](permission-router.mjs) | Holds, claims, and settles exact actions and scoped standing grants. |
| [`gmail-filing-approval.mjs`](gmail-filing-approval.mjs) | Binds one reversible Gmail filing action to a verified message and account. |

## Resuming an action from Messages

When a supported action needs approval, iPhone Agent saves the exact request and texts the owner a short description. Reply `Approve permission <code>` or `Decline permission <code>` in that chat. An unclaimed request expires after 30 minutes. Text `Permission status` to check pending actions and receipts or `Revoke permissions` to cancel pending requests and revoke the grants. Approvals already in dispatch can still finish.

Gmail message filing is the first adapter. Its prompt can offer `Approve permission <code> for 24 hours` to cover the exact operation and up to five future uses of that operation in the same mailbox and iMessage chat. `Approvals: ask` revokes these standing grants. The approval and its transport use the verified direct iMessage chat.

An adapter supplies a schema, a read-only preview, and an executor. An optional adapter scope allows a bounded, named operation on a specific account. The router freezes the validated arguments and checks the standing grant separately from the model’s assessment of whether the operation serves the current request. It keeps owner and policy decisions distinct, and claims the request before allowing any external call. A connector with a separate approval challenge continues to own that challenge. Gmail filing here uses the existing connector's action receipt. Google Workspace form elicitation has no adapter in this change.

The saved request contains operation identifiers rather than the preview subject or the email body. A settled receipt keeps the outcome and a fingerprint. A claimed or unknown action has no automatic replay.


Decision record [016](../docs/decisions/016-the-repository-root-holds-only-the-composition-root.md).

Text `Test permissions` in your direct chat to exercise a one-time approval. This records only a local test receipt and never calls Gmail.

Ask in your own words what is pre-approved or what can be pre-approved. The assistant can read active permissions, expiry, and remaining uses, and revoke one matching permission when you ask. If the name is unavailable, use `Permission status` to find the ID and reply `Revoke permission <id>`. A new standing permission still requires approval of an exact offer in your direct iMessage chat.
