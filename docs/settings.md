# Adjusting your assistant

There are two ways to change how the assistant behaves. Most everyday things you change by texting it. A smaller set of switches lives in one settings file on the Mac.

| You want to change | How |
| --- | --- |
| What it asks you about, what it texts you unprompted, reminders, which model does what | [Text it](#things-you-change-by-texting-it) |
| Whether it can see pictures, react, show typing dots, work unprompted, reach files, run coding tools | [Change a setting](#change-a-setting) |

## Change a setting

Settings live in one file on the Mac the assistant runs on: `~/.config/aa-personal-assistant/env`. Each line is `NAME=value`. A line that starts with `#` is switched off.

1. Open the file:

   ```sh
   open -e ~/.config/aa-personal-assistant/env
   ```

2. Add the line, or change its value. To use a line that starts with `# `, remove those two characters. Put nothing around the `=`.

   ```sh
   EA_PRESENCE=1
   ```

3. Save, then restart the assistant: close its Terminal window and open `tools/start.command` again.

A setting takes effect only after a restart. To check the assistant came back, look for "is watching for owner iMessages" at the end of the log:

```sh
tail -n 5 ~/Library/Logs/aa-personal-assistant.log
```

Keep the settings file private. It holds your keys.

## Things you change by texting it

These need no file and no restart. Say it in your own words.

| To change | Text something like |
| --- | --- |
| What it does without asking | "From now on, start a site audit whenever a staging site changes. No need to ask." |
| What it must always check first | "Always check with me before adding anything to my schedule." |
| Something it keeps asking about | "Stop asking me about that, I don't care." |
| What it texts you unprompted | "Stop the morning rundown." or "Only text me between 9 and 6." |
| A pause on unprompted work | "Stand down until I say." |
| A goal: long work toward a finished result | "Make it a goal: research how projects get found and build me the guide." |
| A loop: the same thing over and over until an end | "Loop this: check the queue every half hour until it is empty." |
| How often it updates you on long work | "Update me on that twice as often." or "Check in on background work every 48 steps." |
| How hard it works in the background | "Go harder on background work." or "Slow the background work down to 40 steps a day." |
| A reminder or a recurring check | "Remind me tomorrow at 8:30 to call the client." or "Check for a reply every hour and text me when one arrives." |
| Which model it uses | "What models can you use?" then "Use that model for site building." |
| A key for a service | Text it the key. It saves it under a name and never shows it again. |

The first three become standing rules. The assistant keeps your own rules in your words, and only your words change them. [What it asks you about](getting-started.md#what-it-asks-you-about) explains how it decides.

### Goals and loops

Work that needs more than one reply carries on in the background as a goal. You can ask for one in plain words, and the assistant also starts one by itself when a job turns out to be long.

- **It needs to know what finished looks like.** If you have not said and it is not obvious, it asks you once. For a loop it asks when to stop. It does not ask when you already told it.
- **It is given a number of steps to work with**, from 24 for a contained job up to 136 for open-ended work.
- **Every 24 steps it texts you a short update** on what it found or built and where to see it, then dives straight back in. You do not have to answer.
- **When its steps are used, it is judged against what finished looks like.** If that is met, it wraps up. If not, it is given more steps and carries on.

Two numbers shape this, and you change both by text:

| What | Usual value | What it does |
| --- | --- | --- |
| Steps between updates | 24 | How much work passes before it checks in. Set it for one goal or for all of them. |
| Steps a day | 144 | The most background work it runs in one day, across everything. This is the guard on cost: each step is a working session of up to 60 model calls, billed to your key. When it is reached, the work picks up the next day. |

- **It can wait on something slow without spending steps.** When it starts a job elsewhere that takes a while, it checks on a timer and picks the work back up when the job is finished.
- **When it keeps failing, it decides what to do next** from the record of what failed: wait and try later, take another route, send you what it has, ask you the one thing only you can unblock, or stop and tell you what was tried.

To stop one, say so: "Stop the guide research." To see what is running: "What are you working on?"

Choosing a model by text, pausing, goals, loops and unprompted work need `EA_AUTONOMY=1`, which the installer sets.

## Settings by what you want

The complete list, with every default, is in the [reference](reference.md#settings). These are the ones people change.

### Reactions, read receipts and typing dots

| Setting | Value | What you get |
| --- | --- | --- |
| `EA_TAPBACK` | `1` | The assistant reacts to your texts: a thumbs-up when work will take a while, and the other standard tapbacks when they fit. |
| `EA_PRESENCE` | `1` | It opens your conversation in Messages when you text it, which marks your text as read and lets a tapback land, and it shows the typing dots while it works. |
| `EA_PRESENCE` | `read` | The same without the typing dots. |

These work by using the Messages window the way a person would. Nothing in macOS has to be weakened, but the Mac has to be set up for it:

1. **Keep the Mac unlocked on the assistant's login, with Messages open.** If the screen is locked, or another user is on screen, nothing can reach the window. In System Settings, Lock Screen, set "Require password after screen saver begins or display is turned off" to Never.
2. **Give Terminal two permissions** in System Settings, Privacy & Security: **Accessibility**, and under **Automation**, both **Messages** and **System Events**.
3. **For read receipts, turn on Send Read Receipts** in Messages, under Settings, iMessage.

The typing dots are made by typing a full stop into the message box and clearing it when work ends. The assistant sends its reply directly and clears the typing indicator separately. A quick reply can arrive before the dots appear. Use `EA_PRESENCE` on a dedicated Mac because it brings Messages to the front.

Only the six standard tapbacks can be sent. Any-emoji reactions need a mode of the `imsg` program that requires System Integrity Protection to be turned off, which this project does not use.

If a tapback does not arrive, the log says why:

| The log says | What to do |
| --- | --- |
| "the Messages window did not respond in time" | Unlock the Mac, switch to the assistant's login, open Messages. |
| "macOS has not allowed this program to control Messages" | Privacy & Security, Automation, Terminal: switch Messages on. |
| "macOS has not allowed this program assistive access" | Privacy & Security, Accessibility: switch Terminal on. |
| "Tapbacks are off for a day" | A tapback failed, so it stopped trying. Fix the cause above; it tries again the next day. |

### Nightly failure reports

At 3 a.m. in `EA_TIME_ZONE`, the worker saves a Markdown report for the previous local day under `diagnostics/reports/YYYY-MM-DD.md` in its data directory (`EA_DATA_DIR`, if set). The report groups recorded failures, shows the evidence, and lists likely causes, proposed fixes, and why each fix may help. It includes uncertainty when the cause is unclear.

The failure journal stores timestamps, fixed failure codes, and HTTP status numbers for model errors. Message text, tool output, and credentials stay out of it. The configured model receives only grouped diagnostic evidence. Quiet days and model failures still get a local report. The worker keeps 30 days of diagnostic files and can catch up on retained failure records after a restart.

### Pictures, videos and voice

| Setting | Value | What it does |
| --- | --- | --- |
| `EA_MEDIA` | `0` | Stops it looking at pictures and videos you text it. Left out, it looks. |
| `EA_VOICE` | `0` | Stops it reading voice messages. |
| `EA_VOICE_TRANSCRIBE` | `0` | Keeps the sound of a voice message on the Mac. A voice message that arrives with no transcription is then not read. |

Looking at a picture sends it to your selected model and bills your provider account. The model needs to support image input. A video is sampled every two seconds, up to 60 frames by default, so a two-minute video is about 60 pictures. See [pictures and videos](getting-started.md#pictures-and-videos).

### Working without being asked

| Setting | Value | What it does |
| --- | --- | --- |
| `EA_AUTONOMY` | `1` | Hourly checks, the morning rundown, the nightly tidy-up, background jobs and learning what you prefer. Leave the line out and it only answers texts and runs reminders. |
| `EA_TIME_ZONE` | An IANA name such as `America/Denver` | Schedules and quiet hours use it. |

With this on, scheduled tasks and its own background runs can use tools that change things or cost credits when the run calls for it. Tell it "always check with me before …" for anything you want held.

### Model and cost

| Setting | Value | What it does |
| --- | --- | --- |
| `EA_MODEL` | An OpenRouter model name | The usual model. It must support tool calling. |
| `EA_LOG_USAGE` | `1` | Logs token counts for every model call, so you can see what a text cost. |
| `EA_IMAGE_DAILY_LIMIT` | `1` to `500` | The most images it may make in a day. |

### What it can reach on the Mac

| Setting | Value | What it does |
| --- | --- | --- |
| `EA_FILES` | `0` | Removes the tools that search, list and read files on the Mac. |
| `EA_SITES` | `0` | Removes the site-building tools. |
| `EA_AGENTS` | `1` | Lets it run Codex or Claude Code when you text it to, in the folders you allow. |

### Thorbit

| Setting | Value | What it does |
| --- | --- | --- |
| `EA_THORBIT` | `0` | Removes the Thorbit connections, tools and skill. |

## If a change does not seem to work

- **Did you restart?** A setting is read only when the assistant starts.
- **Is the line switched on?** A line that starts with `#` is ignored.
- **Read the log.** `~/Library/Logs/aa-personal-assistant.log` names a setting it could not accept and stops with the reason.
- **Did a permission reset?** After a macOS, Terminal or Homebrew update, switch Full Disk Access for Terminal off and on again. See [permissions](getting-started.md#permissions-macos-will-ask-for).
