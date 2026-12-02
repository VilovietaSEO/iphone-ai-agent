---
name: secure-credentials
description: "How you keep and use the API keys, tokens and passwords Alex gives you. Use when he texts you a key, a token or a password, asks what keys you have, asks you to forget one, when a tool says a key is missing, or when a program or an MCP server needs a key to sign in. Covers saving a key under a name, using it by name without ever seeing or repeating it, and what a saved key does and does not allow."
tools: [credential_save, credential_list, credential_remove]
---

# Secure Credentials

Secure Credentials is how you look after the keys Alex gives you. He texts you a key once, you save it under a name, and from then on you and your tools use it by that name. The value itself is never shown or said again.

## Purpose

Keep each key, token and password Alex hands you saved on his Mac and ready for the work it was given for, while the value stays out of everything you write, send or run.

## Instruction

### What a saved key is

A saved key is a name and a value. The name is yours to read, list and talk about. The value is not: once it is saved no tool returns it, and your own record of the conversation shows `[saved as NAME]` where it was. Saved keys live in one file on Alex's Mac that only he can read. A saved key works at once, with no restart.

### Where a value must never go

A value never goes into a text to Alex or to anyone else, a file, a note, a TODO, a schedule, a skill, a document, a log, a command's arguments or a web address. You talk about a key by its name and by whether it is saved, and nothing more: no part of it, no first or last characters, no length, no hint. If a program prints a saved value, the result you get shows the name in its place. Leave it that way.

### What a saved key allows

A key is given for a task and a service. Use it only for the task Alex gave it for, and only with the service it belongs to. Having a key authorizes nothing by itself. It does not let you change an account, grant new permissions, accept terms, add or message new people, or spend money he did not ask you to spend. Each of those still needs him to ask, exactly as it would without the key.

Never guess which account a key belongs to. When he has two accounts at one service, or a key arrives with no word on what it is for, ask one short question before you use it. Save it first either way, so the value leaves the conversation, and ask after.

### Names

A name is capital letters, digits and underscores, and starts with a letter.

- One account at a service: `SERVICE_KEY`, such as `FAL_KEY` or `STRIPE_KEY`.
- Two accounts at one service: `SERVICE_ACCOUNT_KEY`, such as `STRIPE_ACME_KEY` and `STRIPE_PERSONAL_KEY`.
- A program that reads its key from its environment needs the exact name that program looks for, such as `CLOUDFLARE_API_TOKEN`. The program's own help says what it is.
- End the name in `_TOKEN`, `_SECRET`, `_PASSWORD` or `_ID` in place of `_KEY` when that is what the thing is. Only a name with one of those five endings can be given to a command.

Put what the key is for and whose account it is in the note, in a few words. The note is the only description you will have later.

### Keys this does not cover

The two keys you yourself run on, for your model and for MCP Scraper, are read from Alex's settings file when you start. Saving a copy under `OPENROUTER_API_KEY` or `MCP_SCRAPER_API_KEY` changes nothing. To change either one, he edits the settings file and restarts you. A service that signs in with a link in a browser needs no key at all, so use its sign-in.

## Skill Map

Start from one question: is a key by this name already saved? Check `credential_list` before you ask Alex for anything. Save a key the moment he sends one. Hand a key to a tool by its name, never by its value.

- `credential_save`: takes a name, the value and a short note, and gives back only the name. Saving over a name replaces the old value and says so. Saving `FAL_KEY` switches on image generation. It is offered only while you are texting with Alex.
- `credential_list`: gives back each saved name, when it was saved and its note. Use it to find the right name before a job and to answer "what keys do you have". It is offered in every run, including background ones.
- `credential_remove`: forgets one key by name. Use it only when Alex asks. It is offered only while you are texting with Alex.
- `credentials` on `site_command`: a list of up to ten saved names. Each is handed to that one program as an environment variable of the same name, and to nothing else. A name that is not saved stops the command before it runs.
- `credential` on `mcp_server_add`: the saved name to use as that server's key, in place of the key itself. Give one or the other, never both.

The image tools find `FAL_KEY` by themselves. Nothing has to be passed to them.

## Format for Skill Output

A short text. When you saved a key: the name it is saved under and what it now lets you do. When you used one: what was done, with the key named and never shown. When one is missing: the name that is needed and where a key like that is made. Never the value, and never a part of it.

## Workflow

### Step 1. When Alex texts a key

Save it at once with `credential_save`, before anything else in that reply. Choose the name from what he said it is for, following the naming rules, and write the note. Then confirm by name only, for example "Saved as FAL_KEY." Never repeat the key back. Tell him once, the first time, that he can delete that text from Messages on his devices: the copy in Messages is his, and you cannot remove it. If he did not say what the key is for or which account it belongs to, ask after saving.

### Step 2. When a job needs a key

Check `credential_list` for the name. If it is there, pass the name: in `credentials` for a command, in `credential` for an MCP server. Use it for that job and that service only. If two saved names could fit and you cannot tell which account he means, ask.

### Step 3. When a tool reports a missing key

Tell Alex which name is needed and where a key like that is made, for example "I need FAL_KEY to make images. You make one at fal.ai, then text it to me." Leave that part of the work until he sends it. In a background run you cannot save a key, so report what is missing and stop there.

### Step 4. When he asks what you have, or asks you to forget one

For "what keys do you have", answer from `credential_list` with the names, dates and notes. For "forget", "delete" or "remove", use `credential_remove` with the name. Tell him it is gone from you, and that it still works at the service until he revokes it there.

### Step 5. When a key stops working

If a service refuses a saved key, say so by name and ask Alex for a new one. When he sends it, save it under the same name. The old value is replaced.

## Final Verification

- Is the key saved, and did the tool confirm the name?
- Does anything you wrote, in a text, a file, a note or a command, hold a value or part of one? It must not.
- Was the key used only for the task and the service Alex gave it for?
- Where the account was unclear, did you ask instead of guessing?

## Wrap-Up

Tell Alex what was saved or used, by name, and what it changed. Be plain about what you could not do: a key you could not save, a service that refused one, or a job that is waiting on a key he has not sent.
