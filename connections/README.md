# Connections

What the assistant can see in the services the owner has connected, and how it finds and uses the command-line programs on the Mac.

## What it shows

| Question | Tool |
| --- | --- |
| What is connected, and what can you see through it | `connections_overview` |
| What is on my GitHub | `github_repos_list` |
| Pull requests, issues and Actions runs, mine and waiting on me | `github_work_list` |
| What is in my Vercel | `vercel_read` |
| What programs do I have that you could use | `site_program_discover` |

Every one of them reads and changes nothing, runs at once without asking, and works in a goal as well as in a conversation.

## One route, named

A service can be reached two ways: the program on the Mac, signed in as the account the assistant runs as, or a saved token. The overview names which routes are open for each service and what can be seen through each, so the assistant never answers from one route as if it were the other.

The overview also says whose accounts these are. A program the owner installed under their own Mac account is not visible to the assistant.

## Files

| File | Its one job |
| --- | --- |
| [`connection.mjs`](connection.mjs) | The shape of a connection and of the facts it is built from, with the services and routes. |
| [`read-program-facts.mjs`](read-program-facts.mjs) | Finds one service's program, reads whether it is signed in and which account. |
| [`describe-connection.mjs`](describe-connection.mjs) | Turns facts into a connection: its route, what can be seen, the next step. Reads nothing. |
| [`build-vercel-read.mjs`](build-vercel-read.mjs) | Turns a request into one fixed Vercel reading command, or refuses it. |
| [`read-vercel.mjs`](read-vercel.mjs) | Runs that command and returns its output, cut to the last 12,000 characters. |
| [`build-github-command.mjs`](build-github-command.mjs) | Turns a request into one fixed GitHub reading command, with a limit that cannot be exceeded. |
| [`parse-github-output.mjs`](parse-github-output.mjs) | Checks GitHub's answer against a schema before anything is used. |
| [`read-github.mjs`](read-github.mjs) | Runs the GitHub commands and returns rows with a count and whether there may be more. |
| [`pick-program-names.mjs`](pick-program-names.mjs) | Chooses which names found in a folder could be programs that are not switched on. |
| [`discover-programs.mjs`](discover-programs.mjs) | Looks in the account's own program folders and in Homebrew's list. |
| [`connection-tools.mjs`](connection-tools.mjs) | The five tools, wired to the files above. |

## Tests

```sh
node --test connections/connections.test.mjs
```

The decision behind this is [009](../docs/decisions/009-the-assistant-reads-connected-services-through-fixed-reading-commands.md).
