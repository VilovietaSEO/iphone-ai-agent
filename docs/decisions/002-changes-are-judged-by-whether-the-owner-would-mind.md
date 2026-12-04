# 002. Changes are judged by whether the owner would mind, not by proof that he asked

## Context

After the assistant read outside content, and for anything that reached other people, the runtime allowed a change only when a decision model found that the owner's newest text asked for that exact change. Runs nobody was watching were never offered a tool that changed anything.

In use this refused things the owner plainly wanted. A scheduled task he had set up to start a site audit could not start it. Checking on that audit was refused, because the server labels the status tool as not read-only. Removing a watch was refused when the permission had been given several texts earlier. Each refusal became a question to the owner, who sees being asked about obvious things as the failure.

Fixing these one by one meant naming a tool, a kind of run and a kind of schedule in code. The owner asked for the opposite: a system that judges, that the assistant and the owner can adjust without a code change, and that reconsiders a block before asking him.

## Decision

One judgment, `go_ahead`, decides every such change: would the owner want a say in this first. It goes ahead with what he asked for, agreed to or set up, and with ordinary work toward that which he would not think twice about. It holds what reaches other people in his name, spends real money he has not agreed to, removes something of his he did not mention, breaks a rule of his, or has no link to anything he said or set up.

The same judgment is used in a conversation, in a scheduled task and in the assistant's own runs, and is told which of those it is. It is given the conversation in view, his standing rules and what the assistant has learned he does not mind.

A held change gets one second look. The assistant states its case, and a quote of the owner's words counts only after it is found in a text he sent.

His standing rules live in SOUL and change only on his own words. Learned go-aheads live in AGENTS and are kept by the assistant.

The logic is in [`create-go-ahead.mjs`](../../permission/create-go-ahead.mjs). No tool is named there or in the code that calls it, and no kind of run is refused by rule.

## Consequences

The assistant asks far less, and a scheduled task can do the work it was set up for. A wrong call by the decision model now lets a change through where the old rule would have refused it, so the wording of the judgment in [`create-judge.mjs`](../../permission/create-judge.mjs) carries the safety that the hard rule used to carry. When the decision model does not answer, the change is held.

Runs nobody is watching can spend credits and change records when the judgment finds the run calls for it.

One hard rule stays: a run nobody is watching can send mail or messages to other people only through the drafts and replies that run is set up for. That is the path by which hostile mail could have the assistant send the owner's data out, and it is not left to judgment.

Behaviour is tuned by changing the judgment's wording, the context it is given, or the rules, not by adding an exception for one tool. The tests are in [`create-autonomy.test.mjs`](../../autonomy/create-autonomy.test.mjs).
