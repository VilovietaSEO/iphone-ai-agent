# Getting started on your own Mac

This sets up your own copy of the assistant: you text it from your phone, and it works for you through your mail, calendar, Slack and CRM. Plan on about twenty minutes, most of it creating two accounts.

Once it is running, [the reference](reference.md) lists everything you can ask it for, every skill, tool and setting, and what asks before it acts.

## What you need

[Set up a spare Mac](spare-mac.md) as the host. Use your existing iPhone to text the agent. If you want the agent to have its own phone number, follow the [T-Mobile prepaid guide](t-mobile-prepaid.md).

- **A Mac that stays on**, running macOS 14 or newer. The assistant texts through the Messages app, so it cannot run on Windows, Linux or a server.
- **Messages signed in on that Mac with an Apple Account that is not the one on your phone.** You text the assistant the way you would text a person, so it needs its own iMessage address. A second Apple Account with its own email address works.
- **An account and key for your model provider.** OpenRouter is the default. Venice and xfield are also available. Your provider bills for model calls.
- **An MCP Scraper account and key (recommended, not required).** MCP Scraper is how the assistant reads mail, calendars, Slack and the web, and it holds a background copy of the assistant's notes. Without it the assistant still runs, keeps its notes on the Mac, and works with the other tools you connect. Create a key at https://mcpscraper.dev

## Before you install

MCP Scraper is recommended, not required. It adds:

- mail, calendar, Slack, Zoom and CRM, for whichever accounts you connect;
- web research and search results;
- semantic search across notes, transcripts and research you save in MCP Scraper.

Connect the accounts you want to use in MCP Scraper. The assistant only sees what you connect, and you can connect more later. New installs keep assistant state in SQLite on the Mac, even when you connect MCP Scraper for CRM and other tools.

If an existing install was configured to store its notes in a vault, copy and verify those notes in the local database before switching to `EA_MEMORY=local`. Settings for intentional vault use are documented under [Memory](reference.md#memory).

## Install

On a fresh Mac, open the [latest release](https://github.com/VilovietaSEO/iphone-ai-agent/releases/latest), download **Source code (tar.gz)** under Assets, and extract it. Open Terminal, type `cd ` with a space after it, drag the extracted folder into Terminal, and press Return. Run `/bin/bash ./install.sh`. When macOS prompts you to install Apple’s Command Line Tools, finish that installation and run the same command again.

If Git already works on your Mac, you can also install from a checkout.

```sh
git clone https://github.com/VilovietaSEO/iphone-ai-agent.git
cd iphone-ai-agent
./install.sh
```

Setup installs missing local dependencies, including Node 24 with npm, imsg, GitHub CLI, Google Chrome for PDF reports, and Playwright Chromium for website verification. Setup tests Chromium by launching it. If that fails, setup replaces the cached browser for the installed Playwright version and tests again. It uses Apple's Command Line Tools for Git and Python 3. When those tools are missing, macOS opens the installer. Finish the Apple installation and rerun setup. If a package needs Homebrew and Homebrew is missing, setup starts the official Homebrew installer. It may ask for a Mac administrator.

Setup runs Node and Python inside the local sandbox and prepares and launches the packaged desktop helper without touching the browser. If the Mac's Swift compiler and SDK cannot build it, use a compatible Apple toolchain or set `EA_CODE_HELPER` to a verified compatible binary. A Mac that uses messaging only can finish setup and repair the desktop dependency before enabling the local harness. Startup checks the enabled harness through the same probe. The terminal launcher, `iphone-ai-agent start`, and `npm start` all run dependency repair when needed.

Run `./install.sh --dependencies-only` from a checkout, or `iphone-ai-agent install --dependencies-only` after npm installation, to repair dependencies without changing account settings. Setup verifies that Chrome runs and that every declared npm package loads. Source and npm installs carry the same lockfile, so setup can restore missing or broken versions and reuse a healthy dependency tree. Setup recognizes dependencies npm placed alongside the installed app and reuses them when their versions match the lockfile. If an older install has no bundled lockfile, setup prints the matching GitHub release archive when a reinstall is needed. Setup checks that the Messages tool supports iMessage-only sending and updates the Homebrew copy for Apple silicon or Intel when that support is missing. If you configured a custom executable, setup reports what that copy needs. Account sign-in and macOS privacy permissions are handled separately.

The installer asks for your mobile number, your first name, and your model provider's key. You can also supply an MCP Scraper key or a FAL key for image generation. It saves these settings in `~/.config/aa-personal-assistant/env`, readable only by you. Then it checks the keys, sets up your saved state, and offers to start the assistant every time you log in.

Running it again is safe. It keeps the settings you already have.

## Model providers

Choose a provider in the installer or edit `~/.config/aa-personal-assistant/env` and restart the assistant.

| `EA_PROVIDER` | Key setting | Default model |
| --- | --- | --- |
| `openrouter` | `OPENROUTER_API_KEY` or `IMESSAGE_OPENROUTER_KEY` | `meta/muse-ember` |
| `venice` | `VENICE_API_KEY` | `deepseek-v4-1-flash-uncensored` |
| `xfield` | `XFIELD_API_KEY` | `qwen-3.8-27b-uncensored` |

`EA_MODEL` selects a specific model. Use a bare model name with the chosen provider, or use a qualified name such as `venice:glm-5-3-flash-uncensored`. To switch back, set `EA_PROVIDER=openrouter`, remove `EA_MODEL` or set it to an OpenRouter model, and restart with a valid OpenRouter key.

OpenRouter supplies the fallback transcription for voice messages. With Venice or xfield as your model provider, you can keep an OpenRouter key in settings for transcription. xfield requires credits for completions. Its catalog has been verified and live replies and tool calls are still unverified. The xfield spending report shows the assistant's local usage totals.

For model suggestions and a first browser check, see [Use Familiar Chrome with iPhone Agent](chrome-extension.md).

## Permissions macOS will ask for

The assistant runs inside a Terminal window, so the permissions belong to Terminal.

| Permission | Why | Where |
| --- | --- | --- |
| Full Disk Access | To read incoming texts. Messages keeps them in a protected file. | System Settings, Privacy & Security, Full Disk Access. Switch Terminal on, then quit and reopen Terminal. |
| Automation, Messages | To send texts and tapbacks. | macOS asks the first time the assistant sends something. Choose Allow. To change it later: System Settings, Privacy & Security, Automation, Terminal. |

If texts stop arriving after a macOS, Terminal or Homebrew update, switch Full Disk Access for Terminal off and on again.

## Start it and send the first text

```sh
open tools/start.command
```

A Terminal window opens and stays open. That window is the assistant. When it prints that it is watching for your messages, text the Mac's iMessage address from your phone:

> List my scheduled tasks

It should answer within a minute. Then try "Give me the rundown" once your mail is connected.

## Voice messages

You can talk instead of typing. Hold the microphone button in Messages, say what you want and send it. Your iPhone writes down what you said and sends that along with the recording, and the assistant reads it from this Mac. Nothing leaves the Mac for that.

A transcription can mishear a name or a number, so the assistant knows the words came from a voice message and will check with you when something looks off.

If a voice message arrives without a transcription (an older phone, or one sent from a Mac), the assistant can send the recording to OpenRouter when an OpenRouter key is set. OpenRouter bills your account at the transcription model's price. Set `EA_VOICE_TRANSCRIBE=0` in your settings file to keep recordings on the Mac, or `EA_VOICE=0` to have it ignore voice messages.


## Pictures and videos

Text the assistant a picture or a video, with or without words, and it looks before it answers. A screenshot, a photo of a document, a clip of something on site: send it the way you would send it to a person.

A video is sampled on your Mac, one frame every two seconds, and its sound is transcribed. By default the assistant looks at up to 60 frames, so a long video is spread out to cover all of it. The frames are looked at all at once, in parallel, so a long video takes about as long as a short one. You can ask it to look closer ("go frame by frame through the first ten seconds").

Each look sends the picture or frames to your selected model. It needs to support image input. The model provider bills the requests to your key. A video costs more than a picture because it is many pictures. To turn this off, set `EA_MEDIA=0`.


## Read receipts, tapbacks and typing dots

Tapbacks are on when `EA_TAPBACK=1`. Set `EA_PRESENCE=1` as well and the assistant opens your conversation in Messages each time you text it. That marks your text as read, puts it on screen so a tapback can find it, and shows the typing dots while it works. `EA_PRESENCE=read` does the first two without the dots.

All of this works by using the Messages window the way a person would, so the Mac has to be set up for it:

- The Mac stays unlocked, on the login the assistant runs under, with Messages open. If the screen is locked, or another user is on screen, nothing can reach the window.
- Terminal has **Accessibility**, and **Automation** for both Messages and System Events, in System Settings, Privacy & Security.
- For read receipts, **Send Read Receipts** is turned on in Messages, under Settings, iMessage.

The typing dots are made by typing a full stop into the message box and removing it before the reply is sent. The assistant never presses Return, so the full stop is never sent. If something else takes over the window while it is working, the dots stop early. Do not turn this on for a Mac you also type on.

When a tapback cannot be sent, the log says why.

The steps, and what to do when something does not arrive, are in [Adjusting your assistant](settings.md#reactions-read-receipts-and-typing-dots).

## What it asks you about

Most of what the assistant does needs no permission, and it should not ask you about things you plainly would not mind. Before it changes something after reading mail or a web page, before anything reaches other people, and in every run nobody is watching, it makes one judgment: would you want a say in this first.

It goes ahead with what you asked for, agreed to or set up, and with ordinary work toward that. It holds anything that reaches other people in your name, spends real money you have not agreed to, removes something of yours you did not mention, or has no link to anything you said. When it holds something it first reconsiders, and only then tells you in one line what it would do.

You can move that line by saying so:

- “From now on, start a site audit whenever a staging site changes. No need to ask.” It keeps this as a standing rule and stops asking.
- “Always check with me before adding anything to my schedule.” It keeps this too, and asks every time.
- “Stop asking me about that, I don't care.” It notes what it has learned you do not mind.

Scheduled tasks and the assistant's own background runs follow the same judgment, so a task you set up to start an audit can start it. Those runs can use tools that cost credits when the task calls for it. Sending mail or messages to other people from a run nobody is watching stays limited to the drafts and replies that run is set up for.

## What it does without being asked

With `EA_AUTONOMY=1` in your settings, which the installer sets, the assistant also:

- sends a morning rundown at 8 AM and updates your CRM at 4 PM;
- checks your mail and Slack every hour during the day and texts you only when something needs you;
- tidies its own notes overnight and learns how you like to be texted;
- looks into something you said you were interested in, once, and tells you what it found.

You can change any of this by texting it, for example "stop the morning rundown" or "only text me between 9 and 6". Remove the `EA_AUTONOMY` line to have it only answer texts and run reminders.

## Where things are kept

| What | Where |
| --- | --- |
| Your settings and keys | `~/.config/aa-personal-assistant/env` |
| The assistant's state and its notes about you | A local database in the data folder, `memory/memory.db`, with a readable copy in `memory/export/`. If you set a vault, a background copy is kept there. |
| Durable facts from conversations | Local SQLite with a readable copy in `memory/export/durable-memory.md` inside the data folder. |
| Conversation history, usage log, added servers, keys you text it, skills it writes | `~/Library/Application Support/Executive Text Data` |
| Artifacts and sites it builds | `artifacts` and `sites` inside `~/Library/Application Support/Executive Text Data` |
| The log | `~/Library/Logs/aa-personal-assistant.log` |

## Proactive offers

With autonomy enabled, the assistant can occasionally offer to prepare a draft or checklist when a fresh thread, message, or document shows a concrete next step. If two offers arrive together, reply “Start 1” or “Start 2”. For a single offer, reply “Start”. Use “Hide” or “Hide 2” to dismiss just that offer. You can also name an offer to identify it after the conversation moves on.

The assistant checks the sources again before preparing the result. A draft stays in Messages for you to review.

## Durable memory

The assistant keeps a searchable set of facts, preferences, commitments, decisions, and relationships from your conversations. Try texting, “What did I decide about our project schedule? Find the original exchange.” It can search saved facts with `memory_recall` and open the original chat with `conversation_open` when a fact has turn references. Compaction preserves the original exchanges in your local archive.

The assistant looks for facts before older exchanges leave its active conversation window. With nightly upkeep enabled by `EA_AUTONOMY=1`, it processes up to three batches of 40 archived exchanges per run and keeps useful lines it moves out of the MEMORY packet. Archive capture and backfill use conversation history, which is on by default. Capture and backfill use your configured model.

Durable facts stay on this Mac in `memory/memory.db` inside your data folder. You can read the facts-only Markdown export at `memory/export/durable-memory.md`. The export omits evidence quotes, and editing it has no effect on saved facts. The export refreshes when the assistant starts and after facts change. Your vault settings apply to notes and state.

### Meeting briefs that remember earlier decisions

When meeting preparation is enabled, the assistant looks for earlier decisions and recent texts related to the invite. It checks the latest thread and open commitments before suggesting what is still worth doing. The brief can cite the source turn and distinguish a decision you approved from work that already went out.

### Before updating to 0.17.0

Version 0.17.0 upgrades the local SQLite database to schema 2 on first use. Stop the assistant and make a private copy of the full data folder before running the new release, including any SQLite sidecar files that remain. If you set `EA_DATA_DIR`, back up that folder. The default is `~/Library/Application Support/Executive Text Data`. The SQLite write-ahead log can contain committed changes. [SQLite write-ahead logging](https://www.sqlite.org/wal.html#the_wal_file)

If 0.16.0 uses the local database for notes, it requires schema 1. To return to it after the migration, stop 0.17.0, keep its upgraded data folder intact, and set `EA_DATA_DIR` to a copy of the verified pre-upgrade backup. The backup reflects activity through the time it was taken. Keep the upgraded copy for any newer history or facts.

### Forget saved information

Text “Please remove my old coffee preference from your memory.” iPhone Agent checks saved context, memory, and any related work it can stop. It sends a preview of what it found and asks before removing anything. Reply “Yes” or “No” to that preview in the same chat. If another message has intervened or iPhone Agent restarted, text “Forget status” to see the pending preview again. Cleanup needs durable memory, the transcript, and background features enabled.

The reply reports what it verified. If the scope changes before cleanup, the assistant asks you to request a fresh preview. Backups, logs, outside accounts, and shared copies are outside this cleanup.

## Building and deploying sites

The assistant can build two kinds of thing and put them online. An **artifact** is something to look at or use and share by link, such as a dashboard, a report or a calculator; it stays out of search engines. A **site** is a real website meant to be found, such as a business site or a landing page. Both are built and hosted the same way.

For an existing site, text the assistant something like “Find my site repo on GitHub, check the landing page, and show me a local preview.” It can clone or update the project, search files by line, and check the page in Chrome at phone and desktop widths. With a build grant for that project it can run the existing npm checks and open a Next.js preview. The browser opens the preview locally and sends screenshots to your configured model for visual review.

**Connecting GitHub and Vercel.** Either answer yes in the installer's accounts step, or text the assistant "connect GitHub" or "connect Vercel". It starts that service's own sign-in on your Mac and texts you a link, and for GitHub a short code. Open the link on any device and approve. No password or token is ever sent by text.

**Permission.** Project builds and preview deployments have their own grants. You can give a linked Vercel project standing production permission by saying “Always deploy my-guide live for this project.” The assistant can then publish that verified target during requested work, including a background goal. A one-time production deploy, Git push, merge, or separate promotion can use your instruction in the current conversation. Deleting a repository or a project and force-pushing need an instruction for the exact action.

**Other programs.** GitHub, Vercel and Netlify work from the start. To use anything else installed on your Mac, such as Cloudflare's `wrangler` or Amazon's `aws`, text "add wrangler", or list it in `EA_SITE_PROGRAMS` in your settings file. A program you add can do whatever that program can do, so add the ones you trust it with. The first time it uses one in a project, it asks.

Set `EA_SITES=0` in your settings file to remove all of this.

## Using other tools

### Control approval prompts

Text **Show approval settings** to see the mode. Text **Approvals: proceed** to use connected tools for work you request without another assistant approval, including commissioned background goals and scheduled tasks. Text **Approvals: ask** to restore the default approval prompts. These commands are handled directly by Messages intake and the assistant can read the current mode with `approval_status`.

Proceed mode authorizes the work you requested. It leaves macOS permissions, service credentials, configured tool capabilities, and the read-only scope of research handoffs in effect. Self-started background work keeps its existing rules.

MCP Scraper is not the only way to give the assistant more to work with. Ask it to connect an MCP server by text, and give it either an address or a command that runs on this Mac, for example "connect the notes server by running npx with these arguments". A connected command runs as this Mac's user, with everything that user can reach, so connect only programs you trust. Programs such as `npx` and `uvx` are allowed because many MCP servers are started that way, so give the assistant the exact command and arguments you want connected. Ask mode checks your approval. Proceed mode uses your request directly. Set `EA_STDIO_SERVERS=0` in your settings file to turn off command-based connections.

Command-line programs work another way. List them in `EA_SITE_PROGRAMS`, for example `git,gh,vercel,netlify,neonctl,supabase`, and the assistant runs them the way it runs `git`. In Ask mode, changes outside the Mac use the existing project and service approval rules.

Neon, Supabase and similar tools are reached this way, as servers or programs. They are not where the assistant keeps its own notes.

## Files and commands on your Mac

The assistant can search your Mac for files and folders, list what is in a folder, and read a text file. Text it something like "find the lease I saved last month" or "what is in my Downloads folder". It only looks; these tools change nothing.

It never shows or reads the places that hold credentials: `~/.ssh`, `~/.gnupg`, `~/.aws`, your keychains, your browser profiles, and its own settings and data folders. It also never reads a file named like a key or a secret, such as `.env`, a `.pem` or `.key` file, or `id_rsa`. PDFs and Office documents are found and listed, but not read; it tells you what the file is instead.

The first time it looks in Desktop, Documents or Downloads, macOS may ask once whether Terminal may access that folder. Choose Allow. To change it later: System Settings, Privacy & Security, Files and Folders, Terminal.

**A command that belongs to no project.** The assistant can run a command that is not part of any site or artifact, such as installing a program or checking a version. It runs in a `workbench` folder inside the assistant's data folder. Commands that only read run freely. Anything else asks you first: you can say yes, yes always, or no. Only the programs that are switched on can be run, as described above under Other programs.

**A folder you name.** To have the assistant work in a folder you already have, such as a code repository, tell it the folder and a short name: "work in ~/Projects/my-app, call it my-app". After that it can read and change files there and run commands there, with the same permission questions as its own projects. It will not take the whole disk, a credential folder or its own folders. Text "forget the folder my-app" to stop; nothing in the folder is deleted.

Set `EA_FILES=0` in your settings file to remove the tools that search, list and read files.

## Running Codex or Claude Code

The assistant can run OpenAI Codex or Claude Code for you. They are coding agents that work in a terminal: given a written brief, they read a whole project, change files and run commands by themselves. Text the assistant something like "have Codex fix the failing test in my-app", and it writes the brief, starts the agent in that folder, and texts you what the agent reported when it ends. A run can take minutes or hours. You can ask "how is the Codex run going", "tell it to also update the readme" or "stop that run" at any time.

This is off unless you switch it on. Answer yes to the installer's question, or put `EA_AGENTS=1` in your settings file, `~/.config/aa-personal-assistant/env`, and restart the assistant. Codex or Claude Code must already be installed and signed in on the computer it runs on. A run uses your own Codex or Claude plan, exactly as if you had started it yourself.

**Folders and the three access levels.** An agent only runs in a folder you have allowed, at the level you gave. Tell the assistant the folder and the level, for example "let Codex work in ~/Projects/my-app with edit access".

- **read**: the agent can read and search the folder and change nothing. Good for a review or a question about the code.
- **edit**: the agent can change files inside that folder. Codex can also run commands inside its own sandbox, without the network. Claude Code changes files and runs only the commands your own Claude settings on that computer already allow.
- **full**: no limits from the agent's own sandbox. It can run any command, use the network and reach any file your account can.

The assistant asks for the least access a task needs, and a run can never use more than you allowed for that folder. "Stop letting it work in my-app" withdraws a folder. If a computer's own Codex settings force every run to full access, the assistant refuses a read or edit run there and tells you, because it could not hold the run to that level.

**Connecting another computer.** The Mac the assistant lives on is always available. To use another computer, such as a laptop or a build machine, the two computers first have to be able to reach each other, and the assistant uses Tailscale for that. Tailscale is an app that joins your own devices into a private network: they can reach each other from anywhere, and nothing is opened to the internet. Install it on both computers, from tailscale.com/download or the Mac App Store, and sign in to the same account on each. On a Mac, approve the prompt that asks whether Tailscale may add a VPN configuration. On Linux, run the install line from tailscale.com and then `sudo tailscale up`, which prints a sign-in link. Text "is Tailscale working on this Mac?" at any time and the assistant tells you what it sees, including which of your other computers are on the network and at what address.

Then text "set up my MacBook so you can reach it". The assistant makes a key just for that computer and sends you a small file, named for the computer, such as `connect-macbook.command`.

1. Save the file on the other computer, for example in Downloads. On a Mac signed in to Messages you can save it straight from the conversation. Otherwise send it across with AirDrop or email it to yourself.
2. On that computer, open Terminal and run `sh ~/Downloads/connect-macbook.command`. Run it this way and not by double-clicking it, because macOS blocks a downloaded script that is double-clicked.
3. Text the assistant the last line it prints, which begins "Now text your assistant". It connects and reports which agents it found there.

The file is a plain script you can open and read. It asks for no admin password. It starts an SSH listener under your own account that answers only on that computer's Tailscale address, on port 2222 unless you asked for another, so it cannot be reached from the internet or from the network that computer happens to be on. It adds the assistant's public key to `~/.ssh/authorized_keys`, accepted only from the assistant Mac's Tailscale address, and keeps its own files in `~/.config/aa-personal-assistant-door`. Running it again changes nothing that is already in place. If Tailscale is missing or signed out on that computer, or the port is taken, it stops and says so.

The listener comes back after a restart. On a Mac, a Terminal window opens when you log in, says the door is open, and can be closed. A Mac that restarts stays unreachable until you have logged in. On Linux the file adds one `@reboot` line to your crontab, or prints the line when there is no crontab to add it to. The first time an agent works in a folder such as Documents or on an external drive on a Mac, macOS may ask on that Mac's screen whether Terminal may access it.

To undo it, run the same file on that computer with the word remove after it, `sh ~/Downloads/connect-macbook.command remove`, which closes the listener, removes the login item or the crontab line, deletes its folder and takes the key line out again. Then text "disconnect my MacBook", which forgets the computer and deletes its key from the assistant's Mac.

**Using the computer's own remote login instead.** If that computer already has remote login switched on, you can use it and skip the setup file. On a Mac it is under System Settings, General, Sharing, Remote Login. On Linux it is the SSH server your distribution provides. It listens on every network the computer joins, which is why the setup file is the recommended way. Text "connect my MacBook at macbook.example.ts.net, user sam". The assistant texts you one line, the public half of the key, to add to the file `~/.ssh/authorized_keys` in your home folder on that computer. Tell it when you are done. "Disconnect my MacBook" forgets the computer and deletes its key from this Mac; the line you added on the other computer is yours to delete.

**Claude Code on another Mac.** Claude Code keeps its sign-in in the Mac's keychain. A Mac connected with the setup file can use it, because the listener runs inside your own login session. The Mac's own remote login often cannot open the keychain. If a run on a connected Mac says it is not signed in, run `claude setup-token` in a terminal, text the token it prints to the assistant, and ask it to save it as `CLAUDE_CODE_OAUTH_TOKEN`. Each Claude Code run is then given that token for that run only. Codex needs nothing extra.

**What you are taking on.** An agent started by a text can change files and run commands within the level you gave it, on the computer it runs on, with nobody watching each step. At full access that is everything your own account on that computer can do. Runs are billed to, or counted against, your own Codex or Claude plan. Allow the folders and levels you would be comfortable giving a capable contractor, and start with read or edit.

Each run keeps its brief, its output and its result in `~/.aa-personal-assistant/runs` on the computer it ran on. The assistant keeps the keys and the setup files for connected computers in a `computers` folder, and the list of runs in `agent-runs.json`, inside its data folder.

## Generating images

The assistant can make a new image from a description, edit or combine images, and cut the background out of one. Text it something like "make a cover image for the spring report". It sends you a link to the result, or saves the image into the artifact or site it is for.

This needs your own FAL key. Make one at fal.ai and text it to the assistant, which saves it and can make images at once (see Giving it a key below). You can also put it in your settings file, `~/.config/aa-personal-assistant/env`, as `FAL_KEY=`, and restart the assistant. The installer also asks for it, and you can skip the question. Without a key the assistant tells you one is missing and makes nothing.

Each image costs you money, charged by FAL to your account at FAL's price. The assistant sends each request once and never retries one, and it stops after 50 images in a day. Change that number with `EA_IMAGE_DAILY_LIMIT` in your settings file. Vector (SVG) images are not available yet.

## Giving it a key

When the assistant needs a key for a service, such as your FAL key for images or a token for a hosting program, text the key to it. It saves the key under a name, tells you the name, and uses it from then on. There is no file to edit and nothing to restart.

The key is saved on your Mac, in a file only you can read, inside the assistant's data folder. The assistant never shows a saved key again. It can tell you which names it has, and it forgets one when you ask: "what keys do you have" and "forget the Stripe key" both work.

Know where the text itself goes. It passes through iMessage, and through the AI model once, before the assistant saves the key and removes it from its own history. The assistant cannot reach the Messages app, so the copy of that text in Messages, on each of your devices, is yours to delete.

A saved key does not let the assistant do more than you ask. It still asks before it deploys, sends or changes anything, as it did before.

The two keys the assistant itself runs on, for the AI model and for MCP Scraper, are not kept this way. They stay in your settings file, `~/.config/aa-personal-assistant/env`, and changing either one needs a restart.

## Choosing models

Ask which model it uses, tell it to switch to a model such as GLM 5.2 on Venice, or ask it to go back to the model it started with. A new choice has to pass a live tool-call check. Enable the provider key in settings and restart before selecting a newly added provider.

The assistant runs on one usual model, set by `EA_MODEL` in your settings file. A skill can name a different model for its own work: while that skill is in use its model does the thinking, and it is handed the whole conversation so far, so nothing said earlier is lost. Your next text starts on the usual model again.

Ask "what models can you use?" to see the live list with prices, or text "use that model for site building". The assistant tests a model with your key before it saves it. Skills the assistant writes for you can carry a model too.

Choosing a model by text works only when autonomy is on (`EA_AUTONOMY=1`, which the installer sets). The same is true of goals, the work that carries on after a reply, and of saving people and companies to your CRM. With autonomy off, `EA_MODEL` still sets the usual model and a skill's own model line still applies.

## Thorbit (optional)

Thorbit is a paid website growth service from the people who built this assistant. The assistant comes with a connection to it, which you can use, ignore or switch off.

- **Only when you ask.** The assistant can explain what Thorbit includes and costs, send you the payment link and take your kickoff answers by text. It does that when you ask about Thorbit, or ask who could help with your website, search or content, and not otherwise.
- **Connecting as a customer.** Thorbit gives each customer one key. Text the assistant "connect Thorbit with this key" followed by the key from Thorbit, once. From then on it can read what Thorbit has done for your site, read your Reviews comments, Inbox and progress, and send the team a reply when you ask for one. The key is kept on your Mac, in the assistant's data folder. "Disconnect Thorbit" forgets it.
- **Switching it off.** Put `EA_THORBIT=0` in your settings file, `~/.config/aa-personal-assistant/env`, and restart the assistant. That removes the Thorbit offer, data and Reviews tools and the Thorbit skill. If you had connected a key, text "disconnect Thorbit" before you switch it off.

## Share an interactive expense file

Expense splitters you receive in Messages open as local files. The Files command can share the exact original file with a browser guest. Run the listener on the same Mac that owns the file. For sharing beyond that Mac, configure your own HTTPS reverse proxy on a dedicated Files origin and point it at the loopback listener. The listener has no HTTP routes for creating or revoking links.

```sh
iphone-ai-agent files share ~/Downloads/Trip.html 2027-01-10T20:00:00Z http://127.0.0.1:9400
iphone-ai-agent files serve 9400
```

Run `iphone-ai-agent files init` before bringing up the gateway on a fresh installation. Use the loopback origin above to test on that Mac. For a recipient on another device, pass your configured HTTPS origin to `files share`. Set a future expiration. Send only the returned link to your recipient and keep the grant and file IDs. Anyone you give the link to can open it until expiration or revocation. The browser checks the grant on each new fetch. Revocation cannot retrieve an already downloaded copy.

If you already sent the file through iPhone Agent, use `files share-message <chat-rowid> <exact-file-name.html> <UTC-expiration> <HTTPS-origin>` on the sending Mac. It looks for that name in the 500 most recent messages of the chosen direct iMessage chat. If two files have the same name, give the intended file a unique name before sending it again.

To ask for a share link in Messages, first configure the Files gateway on a dedicated HTTPS origin and point `EA_FILE_SHARE_ORIGIN` at it. In your direct iMessage chat, ask the assistant for a link to the sent expense file and give it an expiration. Review the exact file and expiration in the preview. Say yes to send the link back to your chat. Ask the assistant to stop sharing a link issued in that chat. It can find the active links by filename and ask which one you mean. Review the indicated link and approve revoking it. For a link issued from the command line, use its ID with `files revoke`.

```sh
iphone-ai-agent files revoke <grant-id>
iphone-ai-agent files export <file-id> ~/Downloads/Trip-copy.html
```

Export keeps the owner’s original file available after a link is revoked. For an older expense attachment without share metadata, create the expense file again with the current version.

If a Forget preview includes shared files, approving it removes those saved file copies and turns off all of their guest links. The preview also covers matching files whose links were already revoked or expired. Copies a recipient already saved remain outside this cleanup.

### Use a Mac that already has Tailscale Funnel enabled

After running the loopback listener, you can route only that listener through Tailscale Funnel if your tailnet has already enabled it for this Mac.

```sh
tailscale funnel --bg --https=8443 9400
tailscale funnel status
```

Use the HTTPS origin shown in the status output as `EA_FILE_SHARE_ORIGIN`, then restart iPhone Agent. Check the link from a device outside your tailnet. To stop this HTTPS route, run `tailscale funnel --https=8443 off` on the same Mac. The HTTPS route needs the local Files listener running to serve links.

## Compare hotels for a trip

Ask iPhone Agent to compare a few hotels and tell it your dates, travelers and what matters most. It can prepare a private Messages attachment after reading the sources it cites. The guide shows the room, full-stay price when available, travel time to your destination and cancellation terms. The guide labels current room rates, current starting totals, and recorded prices separately. Sort by lowest total or shortest trip when the options are comparable. Open a hotel’s source to review the offer.

To use live room offers, ask iPhone Agent to connect the read-only Brek MCP server at `https://mcp.brek.com/mcp` through its custom connector tool. Then give it the dates, room assignments and destination. The guide uses full-stay Brek rates with their matching room and cancellation information.

A guide is a snapshot. Choose an option in Messages so the assistant can recheck the exact room, current price and terms before any commitment. The guide cannot reserve or pay for a room.

## Get help with a restaurant reservation

Give iPhone Agent the venue or area, date, time and party size. For an existing booking, the original confirmation helps identify the exact reservation. The assistant can look for the venue’s own booking options and check any deposit or cancellation terms it can verify. A direct page read can bring back the source text in one step for a simple contact or policy check.

OpenTable requires provider-approved access for AI automation. If that access is unavailable, iPhone Agent can check the venue’s own reservation or contact page. It can give you the venue’s published contact details or its official booking link along with the date, time, and party size you requested. If an OpenTable reservation already exists, use the management option in your confirmation or account. [OpenTable guest help](https://help.opentable.com/s/article/What-can-a-restaurant-help-me-with?language=en_US) · [OpenTable use restrictions](https://www.opentable.com/c/legal/terms-and-conditions/)

## Stopping, updating and removing it

- **Stop:** close the assistant's Terminal window.
- **Update a checkout:** close the assistant's window, run `git pull --ff-only` in its folder, then open `tools/start.command` again. Startup checks the local dependencies and runs the dependency-only setup if a repair is needed.
- **Stop it starting at login:** `launchctl bootout gui/$(id -u)/com.aa-personal-assistant` and delete `~/Library/LaunchAgents/com.aa-personal-assistant.plist`.
- **Remove everything:** do the step above, then delete the folder, `~/.config/aa-personal-assistant` and `~/Library/Application Support/Executive Text Data`. Its notes stay in your MCP Scraper vault until you delete the vault.

## When something goes wrong

| What you see | What to do |
| --- | --- |
| The installer stops at the model key | Check the selected provider, its key and account credit in your [model provider settings](#model-providers). Then run the installer again. |
| The installer stops at the saved state | The MCP Scraper key is wrong, or no vault has the exact name in `EA_STATE_VAULT`. |
| It starts but never answers | Terminal is missing Full Disk Access, or you are texting from a number other than `EA_OWNER_NUMBER`. |
| It reads texts but cannot reply | Terminal is not allowed to control Messages. See the permissions table. |
| The window says it stopped and is starting again | Read the lines above that message, or the log. A wrong setting is named there. |
| You want to check a setting change | Run `node --env-file="$HOME/.config/aa-personal-assistant/env" main.mjs check` in the folder. |

## What this install does not set up

- **Publishing sites to GitHub and Vercel.** That part reads credentials from a file this installer does not create, so it stays off.
- **A second assistant on the same Mac.** One Messages login runs one assistant.

## Add tools without MCP Scraper

iPhone Agent can use remote HTTPS and local stdio MCP servers on their own.
Tell the agent to add the server by URL or give it the executable and separate arguments.
Use a saved credential for a server that requires an API key or token. For a server that requires browser OAuth, use a connection that already handles the sign-in.
Once added, ask for the job normally. The agent can find the server’s tools and schemas through `search_tools`.
Ask it to refresh the server if you add tools to an already connected server.
For a request across several accounts, each connected server supplies its own account and resource discovery.

To add an existing local plugin, text “Add the plugin at /absolute/path/to/plugin.” Portable folders use `plugin.json` with optional `mcp.json` and `skills/`. Codex-compatible folders use `.codex-plugin/plugin.json` and may declare an MCP configuration file or a skill directory. The folder must belong to the agent’s Mac user. The agent connects the declared MCP endpoints and makes bundled skill instructions and references available to load. Host app mappings and lifecycle hooks are outside the local import format. Plugin headers and stdio environment variables can reference a credential as `${SERVICE_TOKEN}`. When adding the plugin, say which saved credential it may use for each requested variable.

For an installed CLI, ask the agent to find it by executable name and use it for the task. It can use help output to learn the command. First use is authorized for the current request and runs in the agent’s workbench. Use the existing site tools for commands inside a named project.
