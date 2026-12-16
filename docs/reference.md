# What the assistant can do

Everything iPhone AI Agent can do, in one place, for the person who installed it.

This page is written from the code by `node tools/make-reference.mjs`. Run that again after a change; do not edit the page by hand.

## What you can ask for

Text the assistant the way you would text a person. A voice message works too: it reads the transcription your iPhone makes. These are the kinds of thing it can do, each with texts you could send as they are.

| Area | Texts you could send | What handles it |
| --- | --- | --- |
| Daily rundown and calendar | “What needs my attention today?”<br>“Give me the rundown”<br>“What's on my calendar Thursday afternoon?” | Skill: `executive-assistant`. Tools: [Reading your calendar, accounts, Slack and Zoom](#reading-your-calendar-accounts-slack-and-zoom), [Reminders and schedules](#reminders-and-schedules). Look up: `calendar_events`. |
| Mail, Slack and Zoom | “Draft a reply to Dana saying Tuesday works”<br>“Send that draft”<br>“What did we agree on in this morning's Zoom call?” | Skill: `executive-assistant`. Tools: [Acting in mail, calendar, Zoom and Slack](#acting-in-mail-calendar-zoom-and-slack), [Reading your calendar, accounts, Slack and Zoom](#reading-your-calendar-accounts-slack-and-zoom), [Finding MCP tools](#finding-mcp-tools). Look up: `email_draft_reply`, `email_send_draft`, `meeting_transcript`. |
| Research | “What are people on Reddit saying about standing desks?”<br>“What ads is Acme Fitness running right now?”<br>“Research the market for mobile dog grooming in Denver” | Skills: `buyer-research`, `ad-research`, `market-research`, `data-research`. Tools: [Research helpers](#research-helpers), [Finding MCP tools](#finding-mcp-tools). |
| Reminders, schedules and goals | “Remind me tomorrow at 8:30 to call Sam”<br>“Every weekday at 4, check for a reply from the landlord and text me if there is one”<br>“Keep going on that and text me when it's done” | Tools: [Reminders and schedules](#reminders-and-schedules), [To-do list](#to-do-list), [Goals, follow-ups, notes, CRM, models and habits](#goals-follow-ups-notes-crm-models-and-habits). Look up: `scheduled_task_create`, `goal_start`. |
| Skills | “What skills do you have?”<br>“/market-research coffee subscriptions in Austin”<br>“Make a skill for how I like the weekly client report done” | Skill: `skill-maker`. Tools: [Skill tools](#skill-tools). Look up: `skills_list`, `skill_save`. |
| Sites and artifacts | “Build me a landing page for my studio and put it on Vercel”<br>“Make a dashboard of last quarter's sales that I can share by link”<br>“Connect GitHub” | Skills: `site-builder`, `dashboard-reporting-design`, `data-viz`, `nextjs`, `html`. Tools: [Sites, artifacts, commands and sign-in](#sites-artifacts-commands-and-sign-in). Look up: `site_connect`. |
| Connecting your other computers | “Is Tailscale working on this Mac?”<br>“Set up my MacBook so you can reach it”<br>“Which of my computers can you see?” | Skills: `tailscale-network`, `ssh-connection`. Tools: [Your private Tailscale network](#your-private-tailscale-network), [Codex and Claude Code on this Mac and connected computers](#codex-and-claude-code-on-this-mac-and-connected-computers). Look up: `tailscale_status`, `computer_setup_file`, `computer_list`. |
| Codex and Claude Code | “Have Codex fix the failing test in my-app”<br>“Find my open Codex chat for the homepage project”<br>“Show me the latest reply in that Claude Code chat” | Skill: `coding-agents`. Tools: [Codex and Claude Code on this Mac and connected computers](#codex-and-claude-code-on-this-mac-and-connected-computers). Look up: `agent_run_start`, `agent_chat_access`, `agent_chat_list`, `agent_chat_read`, `agent_chat_send`. |
| Images | “Make a cover image for the spring report”<br>“Cut the background out of the logo on the studio site” | Skill: `image-generation`. Tools: [Image tools](#image-tools). |
| Files on the Mac | “Find the lease I saved last month”<br>“What's in my Downloads folder?”<br>“Read the notes file in my Documents folder and sum it up” | Tools: [File tools](#file-tools). |
| Commands and programs | “Which version of git is on this Mac?”<br>“Add wrangler”<br>“Work in ~/Projects/my-app, call it my-app” | Skill: `site-builder`. Tools: [Sites, artifacts, commands and sign-in](#sites-artifacts-commands-and-sign-in). Look up: `site_command`, `site_program_add`, `site_folder_add`. |
| Keys and passwords | “Here's my FAL key: …”<br>“Which keys do you have saved?”<br>“Forget the Cloudflare token” | Skill: `secure-credentials`. Tools: [Saved keys and passwords](#saved-keys-and-passwords). |
| Other MCP servers | “Connect the MCP server at https://mcp.example.com/mcp and call it notes”<br>“Which MCP servers are connected?”<br>“Disconnect notes” | Tools: [Other MCP servers and local plugins](#other-mcp-servers-and-local-plugins). |
| Models | “What models can you use?”<br>“Use that model for site building”<br>“Which model does each skill use?” | Tools: [Goals, follow-ups, notes, CRM, models and habits](#goals-follow-ups-notes-crm-models-and-habits). Look up: `usual_model`, `models`, `skill_model`. |
| Settings and spending | “Only text me between 9 and 6”<br>“Stop the morning rundown”<br>“What have you cost me this week?” | Tools: [Goals, follow-ups, notes, CRM, models and habits](#goals-follow-ups-notes-crm-models-and-habits), [Reminders and schedules](#reminders-and-schedules), [Replies, documents, charts and spending](#replies-documents-charts-and-spending). Look up: `autonomy_settings`, `scheduled_task_update`, `spending_report`. |
| Stopping it | “Stop”<br>“Cancel the competitor research”<br>“Pause everything you do on your own until I say so” | Look up: `goal_update`, `autonomy_settings`. A text sent while it is working is read at once, and a stop ends that work. |

The names in the last column are there so you can find the details further down. You never type them, apart from a skill's name after a slash when you want that skill in particular.

## Skills

A skill is a written way of doing one kind of job, and the assistant has 42 built in. It picks one itself when your text fits what the skill is for, or you can ask for one by name with a slash, such as `/ad-research`.

Each line below is the first sentence of what the assistant itself reads about the skill, so “you” in this section means the assistant and “the owner” means you.

No built-in skill names a model of its own today, so every one of them runs on your usual model. You can give a skill its own model by texting the assistant.

### Skills in no group

| Skill | What it is for |
| --- | --- |
| `ad-research` | Research the ads a business and its competitors are running: pull their live ads from the Facebook Ad Library and the Google Ads Transparency Center (and LinkedIn for business-to-business), read the copy, look at the images, transcribe and break down the video ads, and work out the offers, angles, hooks and formats in use. |
| `buyer-research` | Research what the buyers of a product, service or local business say in their own words: what they want, what triggers the purchase, what they fear, what they praise and complain about, and what they compare. |
| `cloud-site` | Build and operate unique, source-linked sites for a real local business across free or explicitly approved cloud hosts, including GitHub Pages, Cloudflare Pages, Tigris, Vercel, Neon Object Storage, Amazon S3, Azure Blob, Google Cloud Storage, Backblaze B2, and other object-storage hosts. |
| `connections` | Show the owner what you can see and reach in the services the owner has connected, and get a command-line program working when it is missing. |
| `dashboard-reporting-design` | Design, review, or build data dashboards, fixed reports, and configurable report editors. |
| `data-research` | Execute a reproducible evidence-backed study whose conclusions fit its data and method. |
| `data-viz` | Create verified interactive charts, maps, timelines and diagrams with the Claude Data Viz workflow and 35-type library. |
| `deepen-task` | Deepen an existing task or prompt by identifying expert practice, raw source material, specific methods and tools, and independent evidence of correctness, then rewrite the prompt. |
| `image-generation` | Compose and execute FAL image generation, controlled editing, reference-conditioned scenes, source fusion and background removal from an established creative brief. |
| `market-research` | Run the larger study a consultant would do on a market, a niche or a client's competitive position: who competes and how they position themselves, what they offer and charge, what buyers say about them, what people search for and ask, what ads are running, what is changing, and where the openings are. |
| `site-builder` | Build an artifact or a website yourself and put it online: write the HTML, CSS and JavaScript or the Next.js source in a project folder, deploy it to Vercel, Netlify, GitHub Pages or another host, look at the result and fix it. |
| `skill-maker` | How you write, change, suggest or review one of your own skills so the job gets done the same way next time with nobody explaining it again. |
| `thorbit` | How to use Thorbit, a website growth service, from this assistant: connect a Thorbit key, read what Thorbit has done and learned for the owner's site, read and answer Reviews comments and Inbox requests, explain the service, send the payment link, and fill in kickoff answers by text. |
| `translate-technical-nuance` | Find an overlooked product rule, system boundary, data-model distinction, governance constraint, or workflow invariant and translate it into accurate, memorable positioning. |
| `vanilla-page-design` | Present a finished guide or article as a polished, responsive HTML/CSS/vanilla JavaScript reading experience. |

### Skills in the computers group

| Skill | What it is for |
| --- | --- |
| `ssh-connection` | Let this Mac log in to another computer of the owner's, so Codex or Claude Code can be run there: make the setup file the owner runs once on that computer, send it to the owner, connect, and fix a connection that stopped working. |
| `tailscale-network` | Check and explain Tailscale, the private network that lets the owner's own computers reach each other from anywhere, and guide the owner through getting two computers onto it. |

### Skills in the dev group

| Skill | What it is for |
| --- | --- |
| `coding-agents` | Hand a coding job to OpenAI Codex or Claude Code, the command-line coding agents, on this Mac or on another computer the owner has connected over SSH. |
| `database-design` | Design, audit, evolve, optimize, or troubleshoot relational databases and SQL data systems, with explicit Neon/PostgreSQL and generation-aware Turso/libSQL/SQLite guidance. |
| `evidence-to-product-swarm` | Run one long background job that researches a publicly observable software product, iteratively revises an execution-grade spec as understanding changes, builds an original UI and working system in a project, and runs bounded self-healing verification. |
| `html` | Repair or extend an existing HTML/CSS/JavaScript page in its current source and prove the behaviour on a deployed preview. |
| `mac-development` | Evaluate, plan, build, or review native macOS app lifecycle, resource use, Dock and menu bar presence, floating UI, and icon behavior. |
| `make-changelog` | Create, update, audit, repair, and release human-readable project changelogs from verified repository changes. |
| `make-pr` | Prepare, verify, publish, and document focused GitHub pull requests from local Git work. |
| `make-readme` | Research, create, improve, or review a project README using project evidence, reader needs, a first-use path, purposeful media, and verified documentation links. |
| `make-release` | Take a pull request or merged change through a complete, verified software release. |
| `nextjs` | Implement a selected page change in a real Next.js repository and prove the requested behaviour on a deployed preview. |
| `research-system-architecture-diagram` | Research and fact-check a software system architecture, then create an evidence-labeled diagram and deliver it as a page the owner can open. |
| `systems-design` | Design, audit, diagnose or optimize software architecture and execution across applications, shared backends and services. |

### Skills in the system group

| Skill | What it is for |
| --- | --- |
| `distill-durable-memory` | Load when distilling conversation into durable facts with evidence from the owner's own messages. |
| `executive-assistant` | How to do the owner's recurring executive-assistant jobs properly: a rundown of the last 24 hours, a weekly recap, a draft in the owner's own voice, preparing the owner for a meeting, a pass to bring the CRM up to date, and following through on tasks and commitments across mail, calendar, Slack, CRM and memory. |
| `interest-follow-up` | How to look into something the owner said the owner is interested in, once, without having been asked: a plan the owner is weighing, a tool or company the owner wants to understand, a question the owner keeps coming back to. |
| `packet-agents` | Keeps the AGENTS context packet: working conventions, lessons about how to do the work, and the go-aheads you learned. |
| `packet-heartbeat` | Keeps the HEARTBEAT context packet: the checklist read at each sweep. |
| `packet-memory` | Keeps the MEMORY context packet: durable facts, preferences, commitments and decisions about the owner's world. |
| `packet-picture` | Keeps the CURRENT PICTURE context packet: who is who, this week, open loops and active work, rebuilt as a whole. |
| `packet-preferences` | Keeps the PROACTIVE PREFERENCES context packet: what the owner wants to hear about unprompted, what never, when and how, and what the owner's responses show. |
| `packet-soul` | Keeps the SOUL context packet: the owner's standing rules for voice and character, and the owner's two lists, Go ahead without asking and Always ask first. |
| `packet-tools` | Keeps the TOOL PREFERENCES context packet: how the owner wants tools, accounts and programs used, which route or program for which job, what to avoid, and what each connected tool can and cannot do on this setup. |
| `packet-user` | Keeps the USER context packet: who the owner is, how the owner works and decides, how the owner writes, what the owner is focused on, the people and companies that matter, and the interests the owner has voiced. |
| `secure-credentials` | Check available credential names and help the owner manage logins, API keys and tokens privately. |
| `self-upkeep` | How the assistant keeps itself: the rules every change to its context packets shares, the order of the nightly consolidation, and which packet skill holds the rules for each packet. |

## Tools the assistant has

A tool is one single thing the assistant can do, and it has 145 of its own in 20 families. You never call one yourself; the names are here so you can recognise them in its replies and in the log.

Background work means scheduled briefings, scheduled watches, the hourly check, meeting preparation, background goals and the nightly tidy-up. The hourly check also prepares you for meetings and follows up after them. A plain reminder sends its saved text and uses no tools.

Each line is the first sentence of what the assistant itself reads about the tool, so “you” in this section means the assistant and “the owner” means you.

### Reading your calendar, accounts, Slack and Zoom

Reads every connected calendar, lists your connected accounts and Slack conversations, and reads what was said in a Zoom meeting.

When each one is offered differs, so the last column says.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `calendar_events` | Read events from the selected Calendar source over an exact time window. | Always, in a conversation and in every kind of background work. |
| `calendar_saved_events` | Read the calendar snapshot saved on this Mac. | In a conversation only, never in background work. |
| `accounts_list` | Find connected accounts and their exact provider keys, identities, and connection IDs. | Always, in a conversation and in every kind of background work. |
| `slack_conversations` | List the Slack conversations the owner is in, for every connected workspace, as short rows: the conversation ID, whether it is a direct message, a group chat, a private or a public channel, and its name or the other person's user ID. | Always, in a conversation and in every kind of background work. |
| `meeting_transcript` | Read what was said in a Zoom meeting the owner hosted, from its cloud transcript: the speakers and their words. | In a conversation, the hourly check and background goals. |

### Acting in mail, calendar, Zoom and Slack

Drafts and sends mail, files messages, makes and changes calendar events, creates Zoom meetings and posts to Slack.

When each one is offered differs, so the last column says. Needs the matching action in your MCP Scraper account.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `email_draft_reply` | Save an unsent reply in the owner's Gmail drafts, inside the thread it answers. | In a conversation, the hourly check and background goals. |
| `email_draft_new` | Save a new, unsent email in the owner's Gmail drafts. | In a conversation and background goals. |
| `email_send_new` | Send a new email from the owner's account to one person. | In a conversation only, never in background work. |
| `email_send_draft` | Send a draft that is already saved in the owner's Gmail, such as a reply draft. | In a conversation only, never in background work. |
| `email_file` | File one message in the owner's Gmail: archive it, return it to the inbox, mark it read or unread, or star it. | In a conversation only, never in background work. |
| `calendar_event_create` | Put an event on the owner's calendar and invite the people the owner named. | In a conversation only, never in background work. |
| `calendar_event_change` | Change an existing event on the owner's calendar: its time, title, place or description. | In a conversation only, never in background work. |
| `zoom_meeting_create` | Create a Zoom meeting on the owner's account and get its join link. | In a conversation only, never in background work. |
| `slack_message_send` | Send a message to a Slack channel as the owner. | In a conversation only, never in background work. |

### Research helpers

Reads the text of an exact public page, looks at an image, and finds and opens Reddit threads.

When each one is offered differs, so the last column says. Skills that use them: `ad-research`, `buyer-research`, `dashboard-reporting-design`, `data-research`, `evidence-to-product-swarm`, `html`, `image-generation`, `interest-follow-up`, `market-research`, `nextjs`, `research-system-architecture-diagram`, `site-builder`.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `read_source_page` | Read the text of one current public page at an exact URL. | In a conversation only, never in background work. Needs the matching action in your MCP Scraper account. |
| `view_image` | Look at one image by its https address, such as an ad creative, and get back what it shows: the scene, the people, any words in it, the offer and the style. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. |
| `reddit_threads_find` | Find Reddit threads on a topic without opening them. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. |
| `reddit_threads_read` | Open the chosen Reddit threads from a `reddit_threads_find` list and return them with their comments. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. |

### Replies, documents, charts and spending

How a reply reaches you and what it can draw on: a document or a chart sent as a file, a tapback, a grouped search across saved facts, chats and tasks, a way to open the exchanges around a hit, and what the assistant has cost. The grouped search includes connected sources you name in the current request.

When each one is offered differs, so the last column says.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `format_markdown_document` | Finish with a formatted document and its caption. | In a conversation only, never in background work. |
| `make_data_visualization` | Return a standalone interactive bar or line chart as an HTML attachment, with a data table and PNG download. | Only while the `data-viz` skill is in use, in a conversation only, never in background work. |
| `make_expense_splitter` | Finish with a private editable group expense splitter attached in Messages. | In a conversation about shared expenses. |
| `share_expense_file` | Prepare a revocable guest link to an editable expense HTML attachment already sent in this direct chat. | In a conversation only, never in background work. Needs `EA_FILE_SHARE_ORIGIN`. |
| `list_expense_file_links` | Find active expense-file links issued in this chat. | In a conversation only, never in background work. |
| `revoke_expense_file_link` | Preview revoking one active expense-file link issued in this chat. | In a conversation only, never in background work. |
| `recall_search` | Look up current durable memory, saved chats and ongoing or recently completed work. | In a conversation only, never in background work. |
| `conversation_search` | Search your whole conversation with the owner, including older exchanges that were compacted out of view. | In a conversation only, never in background work. Removed by `EA_TRANSCRIPT=0`. |
| `conversation_open` | Read an exchange from your conversation with the owner in full, with the exchanges around it. | In a conversation and meeting preparation. Removed by `EA_TRANSCRIPT=0`. |
| `memory_recall` | Search your durable memory of the owner: facts, preferences, commitments, decisions and people distilled from your whole conversation, including old chats that have left your view. | In a conversation and meeting preparation. |
| `acknowledge_work` | Send a brief acknowledgment in your own words while you start work that needs several checks. | In a conversation only, never in background work. |
| `react_to_message` | Tap back on the owner's latest text the way a person would. | In a conversation only, never in background work. Needs `EA_TAPBACK=1`. |
| `spending_report` | Report what you have cost the owner in model usage over any time frame: calls, tokens in and out, how much was read from cache, and the cost in dollars, broken down by kind of work, by day or by model. | In a conversation and the nightly tidy-up. |

### To-do list

The list of things you asked the assistant to keep track of.

When each one is offered differs, so the last column says.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `todo_list` | List the assistant's private open TODO items, including IDs and recorded due dates. | Always, in a conversation and in every kind of background work. |
| `todo_add` | Save an explicitly requested owner TODO. | In a conversation only, never in background work. |
| `todo_update` | Change an explicitly requested existing TODO by its exact ID. | In a conversation only, never in background work. |
| `todo_complete` | Mark the exact TODO complete when the owner explicitly confirms it is done. | In a conversation only, never in background work. |

### Reminders and schedules

Reminders, briefings on a schedule, and watches that text you only when something turns up.

Each is offered in a conversation only, never in background work.

| Tool | What it does |
| --- | --- |
| `scheduled_task_list` | List this assistant's scheduled tasks, including IDs, next run times, paused tasks, and last run status. |
| `scheduled_task_create` | Schedule a requested reminder, periodic briefing, or conditional watch that texts the owner only when useful. |
| `scheduled_task_update` | Modify or pause an exact scheduled task by its listed ID. |
| `scheduled_task_delete` | Delete an exact scheduled task by its listed ID when the owner asks to delete it. |

### Goals, follow-ups, notes, CRM, models and habits

Work that carries on after a reply, people waiting on you, the CRM, the notes the assistant keeps about you, how it runs itself, and which model does what.

When each one is offered differs, so the last column says.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `approval_status` | Read the owner's approval preference and the Messages commands for changing it. | In a conversation only, never in background work. |
| `goal_start` | For explicit wide or parallel public research, set research with the independent named subjects and shared fields. | In a conversation only, never in background work. Needs `EA_AUTONOMY=1`. |
| `interest_update` | Change something you noted the owner is interested in. | In a conversation only, never in background work. Needs `EA_AUTONOMY=1`. |
| `goal_update` | Start a saved goal only when the owner asks to begin it now. | In a conversation only, never in background work. Needs `EA_AUTONOMY=1`. |
| `reply_track` | Record that someone is waiting on the owner's reply, or update one already recorded, with how much time matters. | In a conversation, the hourly check, background goals and the nightly tidy-up. Needs `EA_AUTONOMY=1`. |
| `promise_track` | Record a promise, in either direction: something the owner told someone the owner would do, or something someone told the owner they would do. | In a conversation, the hourly check, background goals and the nightly tidy-up. Needs `EA_AUTONOMY=1`. |
| `reply_update` | Close a tracked reply or promise that is settled, snooze its reminder, or change how much time matters. | In a conversation, the hourly check, background goals and the nightly tidy-up. Needs `EA_AUTONOMY=1`. |
| `self_status` | Read your cadence, schedules, note sizes, goal results and recent text delivery receipts without a lookup. | Always, in a conversation and in every kind of background work. Needs `EA_AUTONOMY=1`. |
| `models` | Look up the AI models this assistant can use. | Always, in a conversation and in every kind of background work. Needs `EA_AUTONOMY=1`. |
| `usual_model` | Read the assistant's usual and startup models without contacting a provider. | In a conversation only, never in background work. Needs `EA_AUTONOMY=1`. |
| `autonomy_settings` | Read or change how you run yourself when the owner asks: pause or resume, sweeps and learning on or off, Tapbacks on or off when the owner asks to enable or disable message reactions, how often and during which hours you sweep, the hours you may text the owner, how many unprompted texts a day, the waits between them, how many steps of background work pass between your updates on it, and how many steps of it you may run in a day. | In a conversation only, never in background work. Needs `EA_AUTONOMY=1`. |
| `skill_model` | Read or change which model a skill uses, when the owner asks. | In a conversation only, never in background work. Needs `EA_AUTONOMY=1`. |
| `standing_notes_restore` | Put your context packets back to how they were at the last nightly snapshot, or the one before, when the owner asks you to undo changes. | In a conversation only, never in background work. Needs `EA_AUTONOMY=1`. |
| `refresh_standing_context` | Rebuild your context packets now, for example after the owner edited a note by hand. | In a conversation only, never in background work. Needs `EA_AUTONOMY=1`. |
| `standing_note_edit` | Change one line of a context packet: SOUL, USER, PROACTIVE PREFERENCES, MEMORY, AGENTS or HEARTBEAT. | In a conversation, the hourly check and the nightly tidy-up. Needs `EA_AUTONOMY=1`. |
| `proactive_preference_save` | Save, change or remove a standing wish the owner has stated or plainly shown about the texts you send the owner unprompted: what, when and how. | In a conversation and the nightly tidy-up. Needs `EA_AUTONOMY=1`. |
| `crm_save_person` | Add a CRM person, or fill in and correct fields on an existing one, on your own judgment. | In a conversation, scheduled briefings, scheduled watches, the hourly check and background goals. Needs `EA_AUTONOMY=1`. Needs the matching action in your MCP Scraper account. |
| `crm_save_organization` | Add a CRM organization, or fill in and correct fields on an existing one, on your own judgment. | In a conversation, scheduled briefings, scheduled watches, the hourly check and background goals. Needs `EA_AUTONOMY=1`. Needs the matching action in your MCP Scraper account. |
| `crm_log_activity` | Log a call, meeting, email, message or note that really happened on a CRM person or organization. | In a conversation, scheduled briefings, scheduled watches, the hourly check and background goals. Needs `EA_AUTONOMY=1`. Needs the matching action in your MCP Scraper account. |
| `crm_add_task` | Add a new CRM task. | In a conversation, scheduled briefings, scheduled watches, the hourly check and background goals. Needs `EA_AUTONOMY=1`. Needs the matching action in your MCP Scraper account. |
| `save_current_picture` | Replace the current picture with a complete rebuilt version. | In the hourly check and the nightly tidy-up only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `self_schedule_create` | Propose one of your own watch schedules. | In the hourly check and the nightly tidy-up only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `self_schedule_delete` | Delete one of your own schedules by its ID. | In the hourly check and the nightly tidy-up only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `draft_outcome_record` | Record what the owner did with a draft you saved, after reading the thread. | In the nightly tidy-up only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `user_profile_save` | Replace the USER note with a fresh synthesis of who the owner is. | In the nightly tidy-up only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `skill_draft` | Suggest a skill to the owner. | In background goals and the nightly tidy-up only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `goal_notes_append` | Add results to this goal's work file so they survive between steps. | In background goals only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `goal_notes_read` | Read this goal's current work file, 8,000 characters at a time. | In background goals only, never in a conversation. Needs `EA_AUTONOMY=1`. |

### Skill tools

Listing and loading skills, saving and removing the ones the assistant writes, and handling the drafts it suggests.

When each one is offered differs, so the last column says.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `load_skill` | Activate a skill by name and read its complete SKILL.md. | Always, in a conversation and in every kind of background work. |
| `skills_list` | List every skill you have and what each one is for. | In a conversation only, never in background work. |
| `skill_save` | Save a skill of your own: a written way of doing one kind of work that you will follow whenever that work comes up again. | In a conversation only, never in background work. |
| `skill_remove` | Remove a skill you saved yourself. | In a conversation only, never in background work. |
| `skill_drafts` | See the skills you drafted in background runs that are waiting for the owner's answer, or read one in full. | In a conversation only, never in background work. |
| `skill_draft_approve` | Save a drafted skill exactly as it was sent to the owner, once the owner says to keep it. | In a conversation only, never in background work. |
| `skill_draft_discard` | Drop a drafted skill the owner turned down, or one you have replaced with a saved skill. | In a conversation only, never in background work. |

### Pictures and videos you text it

Looking at a picture and watching a video that arrives in a text, including a text with no words. A video is sampled every two seconds on the Mac and its sound is transcribed.

Each is offered in a conversation only, never in background work.

| Tool | What it does |
| --- | --- |
| `attachment_view` | Look at a picture the owner texted you and get back what it shows: the scene, the people, any words in it. |
| `video_watch` | Watch a video the owner texted you. |

### Finding MCP tools

The one tool that finds and loads every other tool from MCP Scraper and from servers you added.

Offered always, in a conversation and in every kind of background work.

MCP Scraper's own tools, for mail, Slack, the CRM, the web and more, are not listed here because the assistant finds them by search when a job needs one, as [the README explains](../README.md#mcp-scraper-tools).

| Tool | What it does |
| --- | --- |
| `search_tools` | Your tools from every connected server are listed here by name only. |

### Other MCP servers and local plugins

Connect and refresh other MCP servers. Add a local plugin to make its skills and MCP tools available.

Each is offered in a conversation only, never in background work.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `mcp_server_add` | Connect another MCP server so that its tools join your list in `search_tools` and load the same way as the rest. | As above. |
| `mcp_server_remove` | Disconnect an MCP server the owner had you add. | As above. |
| `mcp_server_list` | List added MCP servers, including servers from plugins, their transport, availability, and tool count. | As above. |
| `mcp_server_refresh` | Refresh the tool catalog of added MCP servers. | As above. |
| `thorbit_connect` | Connect this assistant to Thorbit with the key Thorbit gave the account owner. | Removed by `EA_THORBIT=0`. |
| `thorbit_disconnect` | Forget the Thorbit key and remove the Thorbit data and Reviews tools. | Removed by `EA_THORBIT=0`. |
| `plugin_add` | Add an owner-approved local plugin folder. | As above. |
| `plugin_list` | List local plugins that have been added, their bundled skills, and their advertised MCP tool counts. | As above. |
| `plugin_remove` | Disconnect one added local plugin and remove its skills from discovery. | As above. |

### Saved keys and passwords

Listing available credential names and their sources.

Offered always, in a conversation and in every kind of background work.

| Tool | What it does |
| --- | --- |
| `credential_list` | Check available credentials and configured provider routes, including OpenRouter, before reporting that a key is missing. |

### Checking a page it built

Opens a built page in a real browser on the Mac at phone and desktop widths, in light and dark, measures it, looks at it and compares it with the design that was asked for. It runs after every deploy of a page.

Offered always, in a conversation and in every kind of background work. Removed by `EA_SITES=0`.

| Tool | What it does |
| --- | --- |
| `page_preview_check` | Open a built page in a real browser at phone width (390) and desktop width (1440), in light and dark, measure it, look at it and compare it with the design that was asked for. |

### Sites, artifacts, commands and sign-in

Building artifacts and sites in project folders, running command-line programs, signing in to services, and recording what you allowed.

When each one is offered differs, so the last column says. Skills that use them: `connections`, `dashboard-reporting-design`, `data-research`, `evidence-to-product-swarm`, `html`, `image-generation`, `make-changelog`, `make-pr`, `make-readme`, `make-release`, `nextjs`, `research-system-architecture-diagram`, `site-builder`.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `site_project_create` | Start a new site project, for an artifact or a site: an empty folder of its own where you write its files. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_project_list` | Find site, artifact, and approved folder projects on this Mac by exact name or list them all. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_file_write` | Write or replace a text file of up to 60,000 characters. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_file_edit` | Change part of a text file in a site project by replacing one exact piece of text with another. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_file_read` | Read a text file in a site project, a page at a time. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_file_list` | List the files in a site project with their sizes. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_file_grep` | Search project text files for literal text, with relative paths and line numbers. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_file_delete` | Delete one file from a site project. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_file_fetch` | Download one image from the web into a site project, at most 5 MB. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_file_copy` | Copy one file from a skill's own folder into a site project, for example the chart library or a working example from `dashboard-reporting-design`. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_command` | Run one command-line program inside a site project's folder: git and gh for GitHub, vercel, netlify, and any other program this assistant has switched on. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_repo_sync` | Clone an exact GitHub repository into an empty project, fetch its updates without changing working files, or fast-forward the current clean branch. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_project_task` | Install locked project packages, including development and optional dependencies, with npm lifecycle scripts disabled, or run an existing build, test, lint or typecheck script. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_local_preview` | Open a project in a temporary local browser at phone and desktop sizes. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `cli_find` | Look up an installed terminal program by its exact executable name on this Mac. | In a conversation only, never in background work. |
| `cli_run` | Run an installed CLI on this Mac for the owner's current request. | In a conversation only, never in background work. |
| `site_program_add` | Switch on one more command-line program for the site tools, such as wrangler, aws or npm. | Only while a skill that uses it is in use, in a conversation only, never in background work. Removed by `EA_SITES=0`. |
| `site_program_remove` | Switch off a program the owner had you add for the site tools. | Only while the `site-builder` skill is in use, in a conversation only, never in background work. Removed by `EA_SITES=0`. |
| `site_folder_add` | Let the site tools work in a folder that already exists on this Mac, such as a code repository, under a short name. | Only while a skill that uses it is in use, in a conversation only, never in background work. Removed by `EA_SITES=0`. |
| `site_folder_remove` | Stop the site tools working in a folder the owner had you name. | Only while a skill that uses it is in use, in a conversation only, never in background work. Removed by `EA_SITES=0`. |
| `site_connect` | Start the sign-in for GitHub, Vercel, Netlify or another enabled program on this Mac, and get back the link, and the code if there is one, to text to the owner. | Only while a skill that uses it is in use, in a conversation only, never in background work. Removed by `EA_SITES=0`. |
| `site_connect_status` | Check whether GitHub, Vercel, Netlify or another enabled program is signed in on this Mac, under which account, and whether a sign-in you started is still waiting for the owner. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_program_list` | List every program the site tools can run, whether each one is installed on this Mac right now and which folder it is in, and the folders that are searched. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `connections_overview` | Show what is connected for the owner: GitHub, Vercel and Netlify, each with its open routes (the program on this Mac, a saved token, a connected account), whether the program is installed and signed in, which account, what you can see through each route, and the one next step. | Always, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `github_repos_list` | List the owner's own GitHub repositories, with whether each is private, when it last changed and the organisations the owner belongs to. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `github_work_list` | List pull requests, issues or recent Actions runs in a GitHub repository, or the pull requests the owner opened or has been asked to review. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `vercel_read` | Read what is in the owner's Vercel through the Vercel program on this Mac: projects, deployments and their status, domains, and one deployment's details or build log. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_program_discover` | List the command-line programs already on this Mac for the account you run as that are not yet switched on for the site tools, such as ones installed with npm, bun or Homebrew. | Only while a skill that uses it is in use, in a conversation and in every kind of background work. Removed by `EA_SITES=0`. |
| `site_permission` | Record the owner's approved permission. | Only while a skill that uses it is in use, in a conversation only, never in background work. Removed by `EA_SITES=0`. |

### Your private Tailscale network

Reads whether Tailscale is installed, running and signed in on the Mac, and which of your other devices are on your private network and at what address.

Offered only while a skill that uses it is in use, in a conversation and in every kind of background work. Skills that use it: `ssh-connection`, `tailscale-network`.

| Tool | What it does |
| --- | --- |
| `tailscale_status` | Read Tailscale, the private network between the owner's own computers, on this Mac: whether it is installed, running and signed in, this Mac's name and 100.x address, whether MagicDNS names are in use, and up to 50 other devices with their addresses and whether each is online. |

### Codex and Claude Code on this Mac and connected computers

Making and sending the setup file for another computer, connecting it over SSH, recording which folders an agent may work in and how far, and starting, checking, listing and stopping Codex and Claude Code runs.

Each is offered only while a skill that uses it is in use. Where it is offered differs, so the last column says. Skills that use them: `coding-agents`, `ssh-connection`, `tailscale-network`. Needs `EA_AGENTS=1`.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `computer_setup_file` | Make the setup file that lets this Mac log in to another computer: the owner runs it there once, and it opens a private SSH door on that computer's Tailscale address, under the owner's own account and with no admin password, and adds this Mac's public key. | In a conversation only, never in background work. Only the `ssh-connection` skill brings it. |
| `computer_connect` | Connect another computer of the owner's over SSH so Codex or Claude Code can be run on it, and report which of the two are installed there. | In a conversation only, never in background work. |
| `computer_list` | List the computers you can run Codex or Claude Code on: this Mac and each connected computer, with its address, user, when it was last reached, which agents were found there and which folders are allowed. | In a conversation and in every kind of background work. |
| `computer_remove` | Forget a connected computer and delete the key pair and the setup file that were made for it on this Mac. | In a conversation only, never in background work. |
| `agent_folder_allow` | Record how much Codex or Claude Code may do in one folder on one computer: read to look and change nothing, edit to change files inside that folder, full for no limits from the agent's own sandbox, or none to withdraw it. | In a conversation only, never in background work. Only the `coding-agents` skill brings it. |
| `agent_chat_access` | Record or revoke permission to browse and read one coding app's chats on one computer. | In a conversation only, never in background work. Only the `coding-agents` skill brings it. |
| `agent_chat_list` | List existing Codex or Claude Code chats on one connected computer, including chats opened outside iPhone Agent. | In a conversation only, never in background work. Only the `coding-agents` skill brings it. |
| `agent_chat_read` | Read a small page of visible messages in the exact chat selected from `agent_chat_list`. | In a conversation only, never in background work. Only the `coding-agents` skill brings it. |
| `agent_chat_send` | Send the owner's approved wording to precisely the selected existing chat. | In a conversation only, never in background work. Only the `coding-agents` skill brings it. |
| `agent_run_start` | Start Codex or Claude Code on a brief in an allowed folder, on this Mac or a connected computer, and get the run's id back at once. | In a conversation and in every kind of background work. Only the `coding-agents` skill brings it. |
| `agent_run_status` | Read one run's state, how long it has run and, once it has ended, the agent's last message. | In a conversation and in every kind of background work. Only the `coding-agents` skill brings it. |
| `agent_run_list` | List the last 20 Codex and Claude Code runs, newest first, with what each was for and its state, without their messages. | In a conversation and in every kind of background work. Only the `coding-agents` skill brings it. |
| `agent_run_stop` | Stop a run that is still going by ending its whole process group on that computer. | In a conversation only, never in background work. Only the `coding-agents` skill brings it. |
| `computer_setup_file_send` | Finish this reply by sending the owner the setup file that `computer_setup_file` made for one computer, as an attachment with its caption. | In a conversation only, never in background work. Only the `ssh-connection` skill brings it. |

### Static-site drafts for GitHub Pages and Vercel

An older, narrower way to look up GitHub and Vercel and stage one static page as a draft.

When each one is offered differs, so the last column says. Needs `EA_GITHUB_OWNER` and `EA_VERCEL_SCOPE`, plus the publishing credentials file on the Mac.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `github_search` | Search GitHub repositories by keywords or qualifiers, or look up an exact repository. | Always, in a conversation and in every kind of background work. |
| `vercel_search` | Find a project in the connected Vercel team by name or deployed HTTPS URL. | Always, in a conversation and in every kind of background work. |
| `stage_static_site` | Create a small private static draft at a new slug for GitHub Pages or Vercel. | Only while the `cloud-site` skill is in use, in a conversation only, never in background work. |

### Image tools

Making, editing and cutting out images through FAL, billed to your own FAL account.

Each is offered only while the `image-generation` skill is in use, in a conversation and in every kind of background work.

| Tool | What it does |
| --- | --- |
| `image_generate` | Make one new PNG image from a prompt through FAL. |
| `image_edit` | Edit one image, join several, or make a new scene from reference images through FAL. |
| `image_remove_background` | Remove the background from one image through FAL and get back a PNG with a transparent background. |

### File tools

Finding, listing and reading files on the Mac. They only look and change nothing.

Each is offered always, in a conversation and in every kind of background work. Removed by `EA_FILES=0`.

| Tool | What it does |
| --- | --- |
| `files_find` | Search this Mac for files and folders. |
| `files_list` | List what is in one folder on this Mac: each file and folder with its size and when it last changed. |
| `files_read` | Read a text file on this Mac, a page at a time. |

### Ending a background run

How a piece of background work ends: it stays quiet, or it hands over a text for you.

When each one is offered differs, so the last column says.

| Tool | What it does | When it is offered |
| --- | --- | --- |
| `report_scheduled_result` | Finish this scheduled run as quiet, unavailable, or a supported notice. | In scheduled briefings and scheduled watches only, never in a conversation. |
| `report_upkeep` | Finish the sweep. | In the hourly check only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `report_nightly` | Finish the nightly consolidation. | In the nightly tidy-up only, never in a conversation. Needs `EA_AUTONOMY=1`. |
| `goal_progress` | Finish this step: continue when more remains, with an update for the owner when this step asks for one or the owner should hear something now; done with the text for the owner; or blocked with the one question only the owner can answer. | In background goals only, never in a conversation. Needs `EA_AUTONOMY=1`. |

## Code and Mac desktop access

When `EA_CODE_HARNESS` is enabled, the assistant can use `run_code` for Python, JavaScript, and TypeScript in a local sandbox. You can text a request in ordinary language, such as “Check which browsers are installed on this Mac”.

Ask iPhone Agent to use Chrome, Safari, Opera, or Opera GX on this Mac. The first request asks you to enable control for that browser. Reply yes or no in the same chat. After you enable it, the grant lasts across tasks and restarts until you revoke it. Ask what browser access is enabled or ask the agent to revoke the specific grant.

The desktop helper checks the current Mac session and rechecks the exact target before using a control. Other desktop apps and connected accounts have their own permissions. Confirm each payment separately. Remote sandboxes have no access to the Mac desktop.

For a reusable browser workflow, the checkout and npm package ship the Local Browser skill folder under `skill-packages/local-browser`. Install the folder as a pinned skill package and then load it in Messages.

### Familiar Chrome bridge preview

A compatible signed Familiar companion must be installed on the same Mac as the worker, with its Chrome extension enrolled in the desired profile. Enable the optional integration with `EA_FAMILIAR_CHROME=1`. The companion needs the bridge protocol with form support. It is shipped separately from iPhone Agent.

- **Chrome control** stays on until you turn it off. Off blocks browsing by this bridge.
- **Form entry and submission** has **Ask** and **Always allow** modes. Ask sends one approval covering the selected form. Always allow handles both steps without a prompt. Confirm each payment separately.

See the [Familiar Chrome setup and first-use guide](chrome-extension.md).



For a hotel search, text a destination and dates. The Mac runs the read-only Familiar Chrome MCP alongside the Messages worker, tries another source if a site fails, and saves brief findings in the goal so it can pick up where it left off. The result goes back to the same Messages chat.



For direct website control, the bridge starts from an address in the owner's direct Messages request. It opens its own tab, follows observed links on that site and can submit an observed ordinary HTML form. It works quietly and texts when it has verified the result or needs the owner to resolve a blocker.

## Permission and what asks first

The assistant reads freely. Anything that changes something outside its own notes, or reaches another person, waits until you have asked for it.

### How a command is sorted

Before the assistant runs a command with `site_command`, the command is sorted into one of these classes, and the class decides whether it runs.

| Class | What it is | Examples | What happens |
| --- | --- | --- | --- |
| Read | Only looks: status, lists, logs, and any program's help or version. | `git status`, `gh pr list`, `vercel whoami`, `netlify status` | Runs at once. |
| Local | Changes only the project folder on the Mac, such as staging and committing. | `git add .`, `git commit -m "First version"` | Runs at once. |
| Outward | Reaches a service outside the Mac: pushing, deploying or creating something there. | `vercel deploy`, `git push`, `gh repo create my-site --public`, `netlify deploy` | Runs when you have allowed that service, or when your text just asked for it. Otherwise the assistant asks you first. |
| Destructive | Deletes something on a service, or force-pushes. | `vercel remove my-site`, `git push --force`, `gh repo delete my-site`, `netlify sites:delete my-site` | Runs only when your text asks for exactly that. No saved permission covers it. |

A program without rules of its own, such as one you added, counts as outward for everything except its help and version. `git` and `gh` count as one service, GitHub.

### How far a yes reaches

A permission is for one service, not for one command, and you choose how far it reaches.

| Scope | What it covers | How you give it |
| --- | --- | --- |
| One project | That service in that one project or named folder. Another project asks again. | Answer yes when it asks: “May I use Vercel for the project my-site? You can say yes for this project, yes always, or no.” |
| General | That service for commands that belong to no project, such as installing a program. | Answer yes when it asks: “May I use Vercel for general commands on this Mac, such as installing a program? You can say yes, yes always, or no.” |
| Always | That service in every project and for general commands. | Answer “yes always” to either question. |

You can take a permission back by texting it. Removing a program or a named folder forgets its permissions too. In background work nothing counts as just asked, so an outward command runs only under a permission you already gave, and a destructive one never runs.

### Sending, changing and connecting

Apart from commands, the same line holds for every tool that changes something.

- **Always checked.** These wait for your own text to ask for that exact thing, every time: `email_send_new`, `email_send_draft`, `calendar_event_create`, `calendar_event_change`, `zoom_meeting_create`, `slack_message_send`, `mcp_server_add`, `mcp_server_remove`, `thorbit_connect`, `thorbit_disconnect`, `skill_draft_approve`, and any tool from an MCP server that changes something. A small decision model reads your words against the action before it runs.
- **Other changes.** To-dos, schedules, drafts, filing mail and the skills it saves run freely while the reply has read nothing from outside. Once the assistant has read mail, a calendar, a file, a page or anything else from outside in that reply, each change is checked against your own words in the same way, so nothing it read can talk it into acting.
- **Background work.** Nothing there counts as asked. It can read, keep its notes and the CRM up to date and save drafts, but it cannot send, invite, post, or change your schedules and to-dos. The only action tools available to ordinary background runs are `email_draft_reply` (the hourly check, meeting preparation and background goals) and `email_draft_new` (background goals). Automatically continued goals have a narrower scope: selected reads and their own work file.
- **Without the decision model.** With `EA_JUDGE=0` the first group does not run at all, the second runs only while nothing from outside has been read, and no new permission, program, folder or sign-in can be added.

### Keys and passwords it saves

In your direct iMessage chat, tell the agent what the credential is for and ask it to store it. You can say “Store it” in a follow-up. The worker saves it in the owner-only environment file and returns a masked receipt.

- **A value is never returned.** `credential_list` answer with names, dates and notes only.
- **Credential text stays out of assistant history.** The Messages worker keeps the credential out of model context and assistant history. Requests that combine credential entry with another action are rejected.
- **What a program prints is blanked.** If a command or any other tool gives back a saved value, the assistant is shown `[NAME]` in its place, and the log is written the same way.
- **Which names a program can be given.** `site_command` can hand a saved value to the one program it runs, as an environment variable of the same name, when the name ends in `_KEY`, `_TOKEN`, `_SECRET`, `_PASSWORD` or `_ID`. For any other name it answers: “Only a saved name that ends in _KEY, _TOKEN, _SECRET, _PASSWORD or _ID can be given to a program, because other names can change how a program runs. Save it under such a name.” A name that is not saved stops the command before it runs.
- **A key changes nothing about permission.** A command that is given a saved key is still sorted and asked about as above.
- **Where else a saved key is used.** An MCP server you connect can be given one by name, and saving one as `FAL_KEY` switches on the image tools at once. The assistant reads its model provider and MCP Scraper keys from settings at startup.
- **Private terminal entry.** Manage saved values on the agent Mac with `iphone-ai-agent credentials`. Use the terminal for values that contain whitespace.

### Running Codex or Claude Code

With `EA_AGENTS=1` the assistant can start Codex or Claude Code in a folder, on this Mac or on a computer you connected. An agent runs only in a folder you allowed, at one of three levels. A run may use less than its folder's level and never more. Each agent is started inside that folder with the brief on its standard input.

| Level | What it means | How Codex is started | How Claude Code is started |
| --- | --- | --- | --- |
| Read | The agent can read and search the folder and change nothing. | `codex exec -s read-only --skip-git-repo-check --json -o <run-folder>/last -` | `claude -p --output-format json --permission-mode dontAsk --tools Read,Glob,Grep,Skill --strict-mcp-config` |
| Edit | The agent can change files inside that folder. | `codex exec -s workspace-write --skip-git-repo-check --json -o <run-folder>/last -` | `claude -p --output-format json --permission-mode acceptEdits` |
| Full | The agent runs with no limits from its own sandbox. | `codex exec -s danger-full-access --skip-git-repo-check --json -o <run-folder>/last -` | `claude -p --output-format json --permission-mode bypassPermissions` |

- **Only on your word.** `computer_setup_file`, `computer_connect`, `computer_remove`, `agent_folder_allow`, `agent_chat_access`, `agent_chat_list`, `agent_chat_read`, `agent_chat_send`, `agent_run_stop` and `computer_setup_file_send` are offered only in a conversation. Making a setup file, connecting a computer and allowing a folder are also checked against your own text, like any other change.
- **A folder that is not allowed.** Asked to start a run there, it answers: “That folder has not been allowed on my-macbook. A folder is allowed when the owner names it and a level: read, edit or full.” Asked for more than the folder's level: “That folder is allowed edit access, and full is more than that. The level is raised only when the owner says so.”
- **Connecting a computer.** The assistant makes a key pair for that one computer. Until the computer accepts the key, the assistant offers two ways in: “The setup file, which is the recommended way in: make it with computer_setup_file and send it, and it is run once on that computer. It needs no admin password, and the door it opens can be reached only over Tailscale. Then connect again with the address, user and port it prints, which is port 2222 unless another was chosen.” “That computer's own remote login: on a Mac, switch on Remote Login under System Settings, General, Sharing; on Linux, install and start the SSH server. It listens on every network that computer joins. Then add the public key line, exactly as it is and as one line, to the file ~/.ssh/authorized_keys in the home folder of the user sam.”
- **The setup file.** `computer_setup_file` writes one shell script and the assistant sends it to you as an attachment. Run once on the other computer, it opens a listener under your own account on that computer's Tailscale address, on port 2222 unless you ask for another, adds the public half of the key, and keeps its files in `~/.config/aa-personal-assistant-door` there. It asks for no admin password and reaches nothing on the network. The computer's name, the port, the public key and this Mac's own Tailscale address are each checked against a strict pattern before they are placed in the script, and nothing else in it varies. The key line is accepted only from this Mac's Tailscale address when that address could be read. Run with the word `remove` after its name, the file takes all of it away again.
- **What reaches the other computer.** Every call is `ssh` with a fixed list of options and the one fixed command `/bin/sh -s`. The folder, the brief and anything else that varies travel inside a small script on standard input, encoded, and never in a command line.
- **Claude Code's token.** When a key is saved as `CLAUDE_CODE_OAUTH_TOKEN`, each Claude Code run is given it in its environment for that run only. It is not written to a file on either computer. Codex is given nothing.
- **In background work.** A run can be started, checked and listed, in a folder you already allowed. Nothing can be connected, allowed, removed or stopped there.

### What the file tools never open

The file tools only look, and some places stay closed to them whatever you ask. Asked to read one, a file tool answers: “That file holds credentials, so it is not read.”

- **Folders that hold credentials:** `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.config/aa-personal-assistant`, `~/Library/Keychains`.
- **The assistant's own folders:** its settings in `~/.config/aa-personal-assistant` and its data folder.
- **Browser profiles:** `~/Library/Application Support/Google/Chrome`, `~/Library/Application Support/Safari`, `~/Library/Application Support/Firefox`, `~/Library/Application Support/Microsoft Edge`, `~/Library/Application Support/Arc`, `~/Library/Application Support/BraveSoftware/Brave-Browser`, `~/Library/Safari`, `~/Library/Containers/com.apple.Safari`.
- **Files named like keys or secrets, wherever they are:** for example `.env`, `.env.local`, `server.pem`, `private.key`, `certificate.p12`, `login.keychain-db`, `id_rsa`, `id_ed25519.pub`.

A PDF, an Office document or any other file that is not plain text is found and listed but not read, and neither is a file over 5 MB. The site tools work only inside their own projects and the folders you name for them, and they will not take the whole disk, a folder that holds credentials or the assistant's own folders.

## Command-line programs

The assistant builds and ships things by running command-line programs on the Mac. It runs each one directly with a list of arguments, never through a shell.

### Programs that work from the start

`git`, `gh`, `vercel` and `netlify` are switched on from the start. The assistant looks for a program in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.volta/bin`, `~/.cargo/bin`, `~/Library/pnpm` and `/usr/bin`, so one installed anywhere else is not found.

### Adding another program

- **By text.** Name the program and ask, for example “add wrangler”. It must already be installed on the Mac, and it is added only when your own text asks for it.
- **In the settings file.** List the programs in `EA_SITE_PROGRAMS`. That list replaces the starting programs, so keep them in it if you still want them.
- **What an added program may do.** Whatever that program can do, so add the ones you trust it with. Until you give it a permission, it asks first for everything except its help and version.
- **Taking one away.** Text the assistant to remove a program it added. Its permissions go with it.

### Signing in

Text “connect GitHub”, or name another service. The assistant starts that program's own sign-in on the Mac and texts you a link, with a short code when there is one. You open the link on any device and approve. No password or token is sent by text, and the assistant is never shown one.

| Service | Program | Sign-in it starts | How it checks |
| --- | --- | --- | --- |
| GitHub | `gh` | `gh auth login --hostname github.com --git-protocol https --web` | `gh auth status` |
| Vercel | `vercel` | `vercel login` | `vercel whoami` |
| Netlify | `netlify` | `netlify login` | `netlify api getCurrentUser` |

For any other program the assistant uses that program's own sign-in command. One that needs a terminal, or a token or key you make on the service's website, you run once on the Mac yourself.

### The map of common programs

This is the list the `site-builder` skill carries of the programs people most often use to build and ship sites. Only `git`, `gh`, `vercel` and `netlify` are switched on until you add another.

| Program | What it is for | Install | Sign in | Check |
| --- | --- | --- | --- | --- |
| git | Version control for every project | Comes with Apple's developer tools | Uses the gh sign-in for GitHub | git --version |
| gh | GitHub: repositories, Pages, Actions | brew install gh | gh auth login --web | gh auth status |
| vercel | Vercel previews and production; builds Next.js on its side | npm install -g vercel | vercel login | vercel whoami |
| netlify | Netlify deploys | npm install -g netlify-cli | netlify login | netlify api getCurrentUser |
| wrangler | Cloudflare Pages and Workers | npm install -g wrangler | wrangler login (not verified on this Mac) | wrangler whoami |
| firebase | Firebase Hosting | npm install -g firebase-tools | firebase login --no-localhost (not verified on this Mac) | firebase projects:list |
| aws | Amazon S3, CloudFront, Amplify | brew install awscli | aws configure sso, then aws sso login (not verified on this Mac) | aws sts get-caller-identity |
| az | Azure Storage sites and Static Web Apps | brew install azure-cli | az login --use-device-code (not verified on this Mac) | az account show |
| gcloud | Google Cloud Storage and Cloud Run | brew install --cask gcloud-cli | gcloud auth login --no-launch-browser (not verified on this Mac) | gcloud auth list |
| flyctl | Fly.io apps | brew install flyctl | fly auth login | fly auth whoami |
| railway | Railway apps | npm install -g @railway/cli | railway login --browserless (not verified on this Mac) | railway whoami |
| supabase | Supabase projects and databases | brew install supabase/tap/supabase | supabase login (not verified on this Mac) | supabase projects list |
| neonctl | Neon Postgres | npm install -g neonctl | neonctl auth | neonctl me |
| heroku | Heroku apps | brew install heroku/brew/heroku | heroku login (not verified on this Mac) | heroku auth:whoami |
| surge | Quick static hosting | npm install -g surge | surge login (not verified on this Mac) | surge whoami |
| doctl | DigitalOcean | brew install doctl | doctl auth init, which needs a token made on DigitalOcean's site (not verified on this Mac) | doctl account get |
| b2 | Backblaze B2 storage | brew install b2-tools | b2 account authorize, which needs a key made on Backblaze's site (not verified on this Mac) | b2 account get |
| stripe | Stripe test payments and webhooks | brew install stripe/stripe-cli/stripe | stripe login | stripe config --list |
| npm, npx, pnpm, bun | Installing packages and building a site on this Mac | Come with Node, or brew install pnpm, brew install bun | None | npm --version |
| ffmpeg, magick, cwebp | Converting video and images | brew install ffmpeg imagemagick webp | None | ffmpeg -version |
| jq, curl, rsync, zip | Reading JSON, fetching, copying, packing | Already on the Mac, or brew install jq | None | jq --version |

## Context packets

A context packet is one short text the assistant reads at the start of every request: 8 of them, each about one thing. You can ask the assistant to read or change any of them. When it reviews conversations on its own, each change must quote your own words. Its nightly and upkeep edits are limited by which packets each may change, the limits per run and per day, and a rule that the packet's skill must be loaded first.

The second column is the first sentence of what the assistant reads about the packet, so “the owner” means you.

| Packet | What it holds | Who may change it | Its skill |
| --- | --- | --- | --- |
| SOUL | The owner's standing rules for voice and character, and the owner's two lists, Go ahead without asking and Always ask first. | you (by asking) | `packet-soul` |
| PROACTIVE PREFERENCES | What the owner wants to hear about unprompted, what never, when and how, and what the owner's responses show. | you (by asking), the assistant's learning after conversations and the nightly tidy-up | `packet-preferences` |
| TOOL PREFERENCES | How the owner wants tools, accounts and programs used, which route or program for which job, what to avoid, and what each connected tool can and cannot do on this setup. | you (by asking), the assistant's learning after conversations and the nightly tidy-up | `packet-tools` |
| USER | Who the owner is, how the owner works and decides, how the owner writes, what the owner is focused on, the people and companies that matter, and the interests the owner has voiced. | you (by asking), the assistant's learning after conversations and the nightly tidy-up | `packet-user` |
| AGENTS | Working conventions, lessons about how to do the work, and the go-aheads you learned. | you (by asking) and the nightly tidy-up | `packet-agents` |
| HEARTBEAT | The checklist read at each sweep. | you (by asking) and the nightly tidy-up | `packet-heartbeat` |
| MEMORY | Durable facts, preferences, commitments and decisions about the owner's world. | you (by asking), the assistant's learning after conversations, the hourly check and the nightly tidy-up | `packet-memory` |
| CURRENT PICTURE | Who is who, this week, open loops and active work, rebuilt as a whole. | the hourly check and the nightly tidy-up | `packet-picture` |

Each packet has its own skill, `packet-<name>`, that holds what belongs in it and what does not.

A request is built in this order: the system text, the packets, the earlier conversation, and your newest message. The system text holds only fixed instructions and never changes, so the start of every request stays the same and the provider can cache it. The packets come after it, from the least often changed to the most, so a change to one disturbs as little as possible.

## Memory

The assistant keeps its notes, its state and its context packets on this Mac first, in a local database at `memory/memory.db` inside the data folder. Nothing in a text waits on the network for them, and the assistant runs with no MCP Scraper at all.

A readable Markdown copy of the packets and the owner context is kept under `memory/export/`. It is read-only: open it to see what the assistant knows, but change it by asking the assistant, because the copy is never read back.

The local worker keeps its state and individual goal records on this Mac. The first state save after upgrading moves existing goals into separate SQLite records. Each goal keeps its own wake time, so ready work can advance while another goal is waiting. Back up the local database to retain this work across reinstalls.

When MCP Scraper and a vault are set, eligible notes are written locally first and copied to the vault in the background. A vault outage never stops a text. On a fresh install, the assistant can restore those notes and import a legacy worker state from the vault. New worker state and goal changes stay on this Mac. If the vault and this Mac both changed a note, this Mac's version wins and the vault's version is kept under `memory/conflicts/`. Until the first copy reaches the vault, the local database is the only copy.

### What stays in MCP Scraper

Mail, Slack, CRM, connected accounts, web research, semantic memory search, and the transcripts and research you ask it to save through MCP Scraper stay there. The default calendar reader uses MCP Scraper. A configured adapter can supply calendar reads independently, and the calendar snapshot is saved locally. The assistant's own notes, state, context packets, owner context and task list are local. The conversation itself is in local files, as before.

### Looking back through the conversation

When older conversation is compacted, the summary says when, through which exchange, that nothing was deleted, and how to read the rest. `conversation_search` finds exchanges by a few words and `conversation_open` reads one with the exchanges around it. The file tools cannot read the data folder, so the assistant goes through these two.

### Choosing where notes are kept

`EA_MEMORY=auto` keeps them locally and copies eligible notes to the vault when one is set. `EA_MEMORY=local` never copies them. `EA_MEMORY=scraper` keeps them only in the vault.

### Other tools

Neon, Supabase and other tools are reachable, but not as storage. Ask the assistant to connect one as an MCP server, with `mcp_server_add` and either an address or a command that runs on this Mac, or name its command-line program in `EA_SITE_PROGRAMS`. A command that runs on this Mac asks for your approval each time it is connected, and `EA_STDIO_SERVERS=0` turns that off.

## Durable memory

When you ask the assistant to remember something or state an explicit decision, correction or commitment, it tries to capture the fact as soon as your message is saved. With background learning on, other recent exchanges become eligible for review after about ten quiet minutes or five pending exchanges. Archive and nightly review continue to catch older material, and the nightly run keeps a durable copy of lines before removing them from the MEMORY context packet. Each fact from chat needs supporting words from you in the cited exchange.

In a conversation, `recall_search` looks across current durable facts, saved chats, and open or retained completed work by default. You can narrow the lookup to one source or ask for older versions of saved facts. To include a connected source, name it and the topic in the same text, such as “Search Gmail for project kickoff.” Search can include Google Calendar events near today, CRM people and organizations, Gmail, or Slack when the service and its search are available.

Recall returns up to four matches per source and reports partial or unavailable coverage. A partial result can leave out an account, a page of results or items beyond the result limit. Use `conversation_open` to revisit cited chat exchanges. Connected results identify the service and original record for follow-up.

Ask about a past detail to use `memory_recall`. It returns up to eight matches and turn numbers for facts saved from chat. Use `conversation_open` to see the original exchange. Compaction keeps the transcript itself.

Meeting prep uses the invite title and attendees to find up to four current facts and four recent owner messages. It can read the owner's words from matching source turns and checks the latest thread and open commitments before proposing next steps.

Durable facts stay on the Mac in `memory/memory.db` regardless of the notes backend. They are kept out of the vault. The readable copy is `memory/export/durable-memory.md`. This copy omits evidence quotes and refreshes on startup and after later updates. See the [upgrade and rollback instructions](getting-started.md#before-updating-to-0170).

## Continuing a long request

With `EA_AUTONOMY=1`, try “Research laptop stands in the background.” Eligible read-only requests can start as a background goal immediately. A slow foreground turn can continue as a goal after a verified read when the remaining work fits that scope. The assistant confirms the handoff only after it saves the goal. Short requests can still be answered in the same reply.

If you say “Take a proper look at the solar installers in Denver and get back to me,” the decision model can recognize that you want the result later. If the model is off, unavailable, or unsure, the request stays in the current conversation.

Automatically continued goals use selected reads for public research or local to-dos, plus their own saved work file. A continued goal can carry a bounded snapshot of to-dos it already read. Other reads may need to run again. Drafts, provider changes and commands are outside this automatic route. Paused background work or a full goal list can prevent a handoff.

For public lookups on several independent subjects, text “Do wide research on Cloudflare Pages and GitHub Pages. Use their official docs and find the published site size limit for each.” Give the subjects and shared questions. The assistant saves the goal, looks up to three subjects in parallel, and sends one report with exact coverage and citations.

Ask “How is the laptop stand research going?” The tasks source in `recall_search` finds active and retained completed goals by title, objective, request, or exact goal ID. Execution and delivery are separate. A result can be complete while Messages acceptance is still unknown.

A finished reply longer than 24,000 characters is sent as Markdown. A goal result beyond the PDF or Word rendering limit is also sent in full as Markdown, within the existing 400,000-character goal work-file limit.

Before upgrading, back up the saved assistant state and goal work files. If you roll back to a version from before automatic continuation, stop the assistant and restore the pre-upgrade state in its configured storage. An older version may reject new goal records.

## Model providers

`EA_PROVIDER` selects OpenRouter, Venice or xfield. OpenRouter is the default. Set `OPENROUTER_API_KEY`, `VENICE_API_KEY` or `XFIELD_API_KEY` for the provider you use.

`EA_MODEL` accepts a name on the default provider or a qualified name such as `venice:glm-5-3-flash-uncensored`. Skill model overrides can select their own configured provider. The assistant lowers its compaction threshold when the model catalog reports a smaller context window.

OpenRouter provides fallback transcription for recordings without a transcript. Venice provides account balance and the assistant records local usage for all providers. xfield's catalog works with the supplied key and needs credits for live completions. See [setup and switching providers](getting-started.md#model-providers).

## Settings

Settings live in one file on the Mac, `~/.config/aa-personal-assistant/env`, one to a line. Change a line, save the file and restart the assistant for it to take effect.

### Required settings

| Setting | What it does | In the example file |
| --- | --- | --- |
| `EA_OWNER_NUMBER` | Your own mobile number in international format, such as +15555550100. The assistant answers texts from this number and nobody else. | Empty |
| `EA_OWNER_NAME` | Your first name. The assistant uses it when it talks about you and to you. | Empty |
| `OPENROUTER_API_KEY` | OpenRouter key when using OpenRouter, the default provider. Get one at https://openrouter.ai/keys | Empty |
| `EA_PROVIDER` | Model provider: openrouter (default), venice or xfield. | `openrouter` |
| `VENICE_API_KEY` | Set a Venice inference key when choosing Venice. | Empty |
| `XFIELD_API_KEY` | Set an xfield key when choosing xfield. | Empty |

### Recommended settings

| Setting | What it does | In the example file |
| --- | --- | --- |
| `EA_TIME_ZONE` | Your time zone, as an IANA name. Schedules and quiet hours use it. | `America/Denver` |
| `EA_AUTONOMY` | 1 lets the assistant work without being asked: hourly checks, the morning rundown, the nightly tidy-up, background jobs and learning what you prefer. Leave it out and the assistant only answers texts and runs reminders. | `1` |
| `EA_DISCRETIONARY_REVIEWS` | 1 lets the assistant work without being asked: hourly checks, the morning rundown, the nightly tidy-up, background jobs and learning what you prefer. Leave it out and the assistant only answers texts and runs reminders. | `1` |
| `EA_PRESENCE` | 1 has the assistant open your conversation in Messages when you text it, which marks your text as read and lets a tapback find it, and shows the typing dots while it works. "read" does the first two without the dots. It works by using the Messages window, so this Mac must stay unlocked, on that login, with Messages open, and Terminal needs Accessibility and Automation for Messages and System Events. Read receipts also need Send Read Receipts turned on in Messages. Leave it out on a Mac you also use yourself. | `1` |
| `EA_TAPBACK` | 1 lets the assistant react to your texts with a tapback. | `1` |

### Optional settings

Remove the leading "# " to use one.

| Setting | What it does | In the example file |
| --- | --- | --- |
| `MCP_SCRAPER_API_KEY` | MCP Scraper key. Recommended, not required. It adds mail, calendar, Slack, CRM, web research and memory search. Get one at https://mcpscraper.dev | Empty |
| `EA_STATE_VAULT` | The exact name of a private, unshared Memory vault in your MCP Scraper account. Set this only if you explicitly use an assistant-state vault. | Empty |
| `EA_MEMORY` | Where the assistant keeps its notes: auto keeps them in the local database and copies them to the vault when MCP Scraper and a vault are set, local never copies them, scraper keeps them only in the vault. The default is auto. | `auto` |
| `EA_STDIO_SERVERS` | 0 stops the assistant from connecting MCP servers that run as a program on this Mac. Connecting one still needs your approval each time. | `0` |
| `EA_OWNER_ABOUT` | One or two sentences about you, used once when the assistant is first set up. | Empty |
| `IMSG_BIN` | Override the Homebrew default for imsg (/opt/homebrew/bin/imsg on Apple silicon, /usr/local/bin/imsg on Intel). | `/opt/homebrew/bin/imsg` |
| `EA_DATA_DIR` | Folder for the assistant's notes database, the conversation transcript, usage log, added servers and the skills the assistant writes. Defaults to ~/Library/Application Support/Executive Text Data | Empty |
| `EA_STATE_PATH` | The path of the note that holds the assistant's state. | `executive-text/worker-state-v1` |
| `IMESSAGE_OPENROUTER_KEY` | A separate OpenRouter key for the assistant, used in place of OPENROUTER_API_KEY. | Empty |
| `EA_MODEL` | The usual tool-capable model. Use a bare name with EA_PROVIDER or provider:model to choose a provider. | Empty |
| `EA_COMPACT_AT_TOKENS` | Maximum prompt size before background compaction. A smaller model window lowers this limit. | `170000` |
| `EA_TRANSCRIPT` | 0 turns the full transcript off and keeps a short rolling history. | `0` |
| `EA_INSPECT_REPLY_CONTEXT` | Save only metadata for the most recent model-backed reply on this Mac. | `1` |
| `EA_JUDGE` | 0 turns off the small decision model and uses cautious defaults. | `0` |
| `EA_LOG_USAGE` | 1 logs token counts for every model call. | `1` |
| `EA_START_ROWID` | Start from a known row of this Mac's Messages database. Leave these out and the assistant starts with the next text you send. | Empty |
| `EA_DIRECT_AFTER_ROWID` | Start from a known row of this Mac's Messages database. Leave these out and the assistant starts with the next text you send. | Empty |
| `EA_TRY_TASK` | Which scheduled task `node main.mjs try-task` runs. Defaults to Morning rundown. | `Morning rundown` |
| `EA_SITE_PROGRAMS` | Programs the site tools may run, by name. The default is git,gh,vercel,netlify. Add any other program installed on this Mac. You can also text the assistant to add one. | `git,gh,vercel,netlify` |
| `EA_SITES` | 0 removes the site-building tools. | `0` |
| `EA_FILES` | 0 removes the tools that search, list and read files on this Mac. | `0` |
| `EA_MEDIA` | 0 stops the assistant from looking at pictures and videos you text it. Each look sends the picture or video frames to the selected model, which must support image input. | `0` |
| `EA_VOICE` | 0 stops the assistant from reading voice messages you send it. It reads the transcription your iPhone makes, which is already on this Mac. | `0` |
| `EA_VOICE_TRANSCRIBE` | 0 keeps the sound of a voice message on this Mac. If Apple supplies no transcription, an OpenRouter key enables remote transcription. | `0` |
| `EA_VOICE_MODEL` | The OpenRouter transcription model used when a voice message arrives with no transcription. | `openai/whisper-large-v3-turbo` |
| `EA_AGENTS` | 1 lets the assistant run Codex or Claude Code when you text it to, on this Mac or on a computer you connect, in the folders you allow. | `1` |
| `EA_THORBIT` | 0 removes the Thorbit offer, data and Reviews tools and the Thorbit skill. | `0` |
| `FAL_KEY` | Your own FAL key, for the image-generation skill. Each image is billed to your FAL account. Make a key at https://fal.ai | Empty |
| `EA_IMAGE_DAILY_LIMIT` | The most images the assistant may make, edit or cut out in one day, from 1 to 500. | `50` |
| `EA_GITHUB_OWNER` | Publishing sites to GitHub and Vercel. This needs credentials on the Mac that install.sh does not set up; see docs/getting-started.md. | Empty |
| `EA_VERCEL_SCOPE` | Publishing sites to GitHub and Vercel. This needs credentials on the Mac that install.sh does not set up; see docs/getting-started.md. | Empty |

### Code harness settings

| Setting | What it does | In the example file |
| --- | --- | --- |
| `EA_CODE_HARNESS` | 1 enables run_code for local sandboxed work and configured optional remote work. Desktop operations use separate owner approval. | `0` |
| `EA_FAMILIAR_CHROME` | Opt-in Familiar Chrome bridge. Requires the signed form-capable Familiar companion and a paired Chrome profile under the worker's macOS account. | `0` |
| `EA_CODE_BACKEND` | Preferred sandbox for automatic requests when the remote provider is configured. | `local` |
| `EA_CODE_HELPER` | Absolute path to the built Mac desktop helper, if configured outside the standard setup. | Empty |
| `EA_CODE_REPO` | Absolute path for the owner-selected Git repository used by relevant requests. | Empty |
| `EA_CODE_REPO_ID` | Exact GitHub owner/repository name for GitHub actions on the selected repository. | Empty |
| `EA_CODE_GH` | Absolute path to a signed-in GitHub CLI, if installed outside a standard location. | Empty |
| `EA_LIFE_ROOT` | Absolute path for the private life workspace, which defaults to ~/life. | Empty |
| `EA_CODE_PACKAGE_MANIFEST` | Absolute path to an owner-private manifest for the optional Thorbit packages. | Empty |
| `EA_CODE_PYTHON` | Absolute path to the Python runtime selected for the optional Database v2 tools. | Empty |
| `EA_E2B_TEMPLATE_ID` | Optional E2B sandbox. Use the exact approved isolated template. The host uses https://api.e2b.app. Remote sandboxes have no access to the Mac desktop. | Empty |
| `EA_E2B_BUILD_ID` | The verified build ID for the approved E2B template. | Empty |
| `E2B_API_KEY` | Load the E2B key on the host from your credential store. The key is never sent to guest code. | Empty |

### Pilot assistant mail settings

| Setting | What it does | In the example file |
| --- | --- | --- |
| `EA_PILOT_MAIL_ALIAS` | The agent’s address on its own Mailgun mail domain. | Empty |
| `EA_PILOT_MAILGUN_REGION` | Region of the pilot Mailgun domain (us or eu). Defaults to us. | Empty |
| `EA_PILOT_MAILGUN_READ_KEY` | Restricted read API key for a dedicated pilot Mailgun account. | Empty |
| `EA_PILOT_MAILGUN_SEND_KEY` | Optional domain sending key. Leave empty for a read-only pilot inbox. | Empty |
| `EA_FILE_SHARE_ORIGIN` | Private Files. Optional HTTPS origin of the dedicated private Files gateway. Enables approval-bound expense sharing in Messages. | Empty |
| `EA_CAPABILITY_SETTINGS` | Optional absolute path to the owner-controlled JSON capability settings. See docs/capability-adapters.md for Calendar and the HTTP, MCP and CLI transports. | Empty |

## Where things are kept

The assistant keeps its working files in one data folder on the Mac, `~/Library/Application Support/Executive Text Data` unless `EA_DATA_DIR` names another. Three things live elsewhere.

| What | Where |
| --- | --- |
| Your settings and keys | `~/.config/aa-personal-assistant/env` |
| A background copy of the assistant's notes and state | The vault named in `EA_STATE_VAULT`, in your MCP Scraper account, when you set one |
| The log | `~/Library/Logs/aa-personal-assistant.log` |

### Inside the data folder

Each of these appears the first time the assistant needs it, so a new install has only some of them.

| Path | What it holds |
| --- | --- |
| `transcript.jsonl` | The conversation so far, one exchange per line. |
| `checkpoint.json` | The summary of older exchanges that were moved out of view to keep the conversation a workable size. |
| `archive.jsonl` | Those older exchanges in full, so the assistant can still search them. |
| `usage/YYYY-MM.jsonl` | The usage log: one line for every model call and every image, a file for each month. |
| `tools-loaded.json` | Which MCP tools it used lately, so they are ready for the next text. |
| `servers.json` | The other MCP servers you had it connect, with the key you gave for each. |
| `credentials.json` | The keys and passwords you had it save, in a file only your own account on the Mac can read. |
| `skills/<skill-name>/SKILL.md` | A skill the assistant wrote and saved. |
| `skills/.package-publication.sqlite3` | A local coordination file that keeps concurrent skill installs, saves, and removals in order. |
| `skills-drafts/<skill-name>.md` | A skill it drafted in the background that is waiting for your answer. |
| `goals/<goal-id>.md` | The work file of one background goal. |
| `artifacts/<project-name>/` | The files of one artifact. |
| `artifacts/.records/<project-name>.json` | What that artifact is: its name, its kind and what it is for. |
| `sites/<project-name>/` | The files of one site. |
| `sites/.records/<project-name>.json` | What that site is: its name, its kind and what it is for. |
| `workbench/` | Where a command that belongs to no project runs. |
| `computers/computers.json` | The computers you had it connect: each one's name, address, user, when it was last reached and which agents were found there. |
| `computers/<computer-name>.key` | The private key made for one connected computer. It never leaves the Mac. |
| `computers/<computer-name>.key.pub` | The public half of that key: the one line the other computer keeps. |
| `computers/connect-<computer-name>.command` | The setup file made for one computer, which you run once on that computer. It holds the public half of the key and no secret. For a Linux computer the name ends in .sh. |
| `computers/known_hosts` | The identity each connected computer showed the first time, so a different computer at the same address is refused. |
| `memory/memory.db` | The assistant's notes, state and context packets, in one local database. This is the working copy. Two small files named memory.db-wal and memory.db-shm sit beside it while it is open. |
| `memory/export/context-packets.md` | A readable copy of the context packets, rewritten each time they are loaded. Read it, but change them by asking the assistant: this copy is never read back. |
| `agent-runs.json` | The Codex and Claude Code runs it started: where, at which level, how each ended and the session to continue. The agents' own messages stay on the computer they ran on. |
