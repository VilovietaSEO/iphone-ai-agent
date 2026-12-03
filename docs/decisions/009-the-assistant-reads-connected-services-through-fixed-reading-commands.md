# 009. The assistant reads connected services through fixed reading commands

## Context

People install command-line programs such as Vercel and GitHub's, and expect their assistant to see what is in those services. Three things stood in the way. The assistant answered from whichever of two routes it happened to use, the program on the Mac or a saved token, without saying which. Its list of Vercel projects was cut to twelve without saying so. And it had no view of what was installed, so after an install it could say the program was missing and ask again.

## Decision

The assistant gets a small set of read-only tools, each of which turns a request into one fixed command and checks the answer before using it.

`connections_overview` is the doorway. It reads each service's program, whether it is signed in and as whom, and says which routes are open, what can be seen through each and the one next step. The other tools read GitHub's repositories, pull requests, issues and runs, Vercel's projects, deployments, domains and build logs, and the programs already on the Mac.

A request never becomes a free-form command. The command is built from named parts, an argument that does not fit is refused, and every limit is clamped. GitHub's answer is checked against a schema at the point it comes in.

A list says how many it holds and whether there may be more. The saved-token Vercel listing follows its paging cursor and says when it stopped.

A stage for a Vercel draft says which route it uses and what the plan must be before it will publish.

The tools sit in one folder with one job per file, and a skill, `connections`, names them so they load when the owner asks what is connected.

## Consequences

The assistant can say what it sees, from which account, and what it could not see, and a missing program has a next step.

The reading commands are fixed, so a service feature with no command here, such as an environment variable's name, is still reached through `site_command` inside a project.

Vercel's program prints text, not data, so its output is returned as text and not parsed.

What the assistant sees is limited to the account it runs as. A program the owner installed under their own Mac account stays invisible, and the overview says so.
