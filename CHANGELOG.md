# Changelog

## [Unreleased]

### Added

- Standing rules. When the owner says something may be done without asking from now on, or must always be checked first, the assistant saves it in his words in SOUL under "Go ahead without asking" or "Always ask first". Only the owner's own words can change those lists. The runtime reads them every time it decides whether a change is his.
- A scheduled task the owner set up can now make the change its own instruction calls for, such as starting an audit. A watch the assistant made for itself still cannot, unless a standing go-ahead covers it.
- Built-in Thorbit connections: an offer server that needs no key and connects at start, and Thorbit data and Thorbit Reviews servers that connect when the owner texts a Thorbit key, through the new `thorbit_connect` and `thorbit_disconnect` tools. A bundled `thorbit` skill tells the assistant how to use them. `EA_THORBIT=0` removes all of it.

### Removed

- The bundled skill catalog now includes 31 skills.

### Fixed

- Permission the owner gave earlier in a conversation was not counted. The check that decides whether a change is his now reads the whole conversation in view, treats his earlier texts as his words, and includes a text he sends while the assistant is working.
- Checking on a running site crawl or audit was treated as a change, so it was refused in scheduled runs and needed a fresh ask in conversation. It is a read now.
- The assistant can change or remove a watch it made for itself without being asked.

## [0.1.0] - 2026-12-02

### Added

- First source-available release of iPhone AI Agent for personal and internal business self-hosting.
- Setup guides for an always-on Mac, a dedicated iMessage account, and an optional prepaid phone number.
- iMessage reminders, recurring briefings, connected tools, and optional Codex and Claude Code runs.
