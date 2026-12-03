# 011. The overview comes first and is always offered

## Context

After 0.8.1 the owner asked the assistant three things: what it could reach in Vercel, to connect GitHub, and to install Vercel. It answered the first two from the older search tools and the third with a version number for a program that, when the Mac was checked, was not installed. The overview and the new readers were never called, because the tools that carry them load only when a skill is in use and the assistant did not load it.

## Decision

`connections_overview` is offered from the first round of every conversation, with no skill needed, and the guidance for GitHub and Vercel questions says to run it before saying a service is connected or a program is or is not installed or signed in.

The descriptions of `github_search` and `vercel_search` now say that they read through a saved token and say nothing about the programs on the Mac.

GitHub's readers fall back to the saved token when the program is missing or not signed in, so reading the owner's repositories works whenever either route does. When a service is readable through the token or a connected account but its program is not ready, the overview says reading works and the program is needed only to run commands and deploy.

The reason for offering it first is the cost of the failure: a claim about what is installed that no tool backs.

## Consequences

One small tool is in every round, at a cost of a few hundred tokens.

The assistant can still ignore it. The guidance and the descriptions make the right call the obvious one, and nothing forces it. A claim about a program is still the model's words.

Vercel's program route has no token fallback, because the saved-token helper can only list projects and publish a draft.
