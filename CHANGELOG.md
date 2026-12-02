# Changelog

## [Unreleased]

### Added

- How to search. The research guidance in the system text now covers reading what a search request is really asking, resolving what "this" or "my truck" points at, choosing between one search and two to four run side by side, writing queries the way people search, reading titles and snippets before opening a page, and searching again with better words when the first results show the real question.
- Pictures and videos by text. A text that comes with a picture or a video, or is nothing but one, now reaches the assistant with a note saying what came. `attachment_view` shows it a picture. `video_watch` plays a video: a frame every two seconds taken on the Mac, the sound transcribed, up to 60 frames unless asked for more, and a long video spread out so all of it is covered. The frames go to the model four to a request, up to 50 requests at the same time, each retried twice if it fails, and one last request combines the notes with what was said. A part that never comes back is named in the answer and the rest is still used. Nothing needs installing: frames come from a small helper in `imessage/video-frames`, built from the Swift source beside it. Each look sends the picture or the frames to your model on OpenRouter. `EA_MEDIA=0` turns it off.
- One judgment instead of a permission check. When the assistant is about to change something after reading outside content, when something reaches other people, and in every run nobody is watching, the runtime asks one question: would the owner want a say in this first. It goes ahead with what he asked for and with ordinary work he would not think twice about, and holds only what he would want a say in. Runs nobody is watching can now use tools that change things, each use judged against what the run is for.
- `second_look`. Being held is a first judgment. The assistant can make its case once per held change, and a quote of the owner's words is checked against the saved conversation before it counts. If the second judgment clears it, the change is made without asking him.
- Rules the assistant and the owner can both adjust. The owner's own standing rules live in SOUL under "Go ahead without asking" and "Always ask first", and only his words change them. What the assistant learns he does not mind goes in AGENTS under "Learned go-aheads", which the assistant maintains itself. The judgment reads all three every time.
- Built-in Thorbit connections: an offer server that needs no key and connects at start, and Thorbit data and Thorbit Reviews servers that connect when the owner texts a Thorbit key, through the new `thorbit_connect` and `thorbit_disconnect` tools. A bundled `thorbit` skill tells the assistant how to use them. `EA_THORBIT=0` removes all of it.

### Removed

- The bundled skill catalog now includes 31 skills.

### Fixed

- A text that began with the word Thorbit, or with `/thbt`, `/tbt` or `/tt`, was silently ignored. Those were left over from a private setup where a second program shared the phone number. Every text from the owner is now answered.
- Permission the owner gave earlier in a conversation was not counted. The judgment now reads the whole conversation in view, treats his earlier texts as his words, and includes a text he sends while the assistant is working.
- Checking on a running site crawl or audit was refused in scheduled runs, and a scheduled task could not start the work it was set up for, because runs were never offered tools that change things.

## [0.1.0] - 2026-12-02

### Added

- First source-available release of iPhone AI Agent for personal and internal business self-hosting.
- Setup guides for an always-on Mac, a dedicated iMessage account, and an optional prepaid phone number.
- iMessage reminders, recurring briefings, connected tools, and optional Codex and Claude Code runs.
