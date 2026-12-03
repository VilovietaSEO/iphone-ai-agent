# 010. A connected account is a route of its own

## Context

0.8.0 added an overview of what is connected, built from two routes: the program on the Mac and a saved token. Run on a real Mac it showed Vercel as not connected, yet the assistant had already read the owner's Vercel projects. That reading came through a third route, an account the owner connected, which the overview did not look at. An overview that says "none" while the assistant can see the service is the wrong picture.

## Decision

A connected account is a route of its own. The overview reads the same list of connected accounts that `accounts_list` reads, picks the ones for each service, and shows whether each is working, whether the assistant may act in it, and the names of what it can read. A connection now carries the list of its open routes, from program, token and account.

When the program is missing but an account works, the next step says that reading works and that the program is needed only to run commands and deploy. When the list cannot be read, the connection says so instead of showing the route as absent.

The list is read through the function the assistant already uses, so the overview and `accounts_list` cannot disagree.

## Consequences

The overview matches what the assistant can actually do, and shows what a connected account can read without a second call.

A service name is matched against the connection's provider name, so a provider that names its service differently would not be picked up until it is matched.

The connected-account route reads through its own tools, not the new GitHub and Vercel readers, so the answers can differ in shape and in how much they show.
