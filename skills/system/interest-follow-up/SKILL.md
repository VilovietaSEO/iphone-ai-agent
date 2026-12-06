---
name: interest-follow-up
description: "How to look into something Alex said he is interested in, once, without having been asked: a plan he is weighing, a tool or company he wants to understand, a question he keeps coming back to. Used by the background work the assistant starts by itself after noticing an interest. Not for research he asked for (use the research skills) and not for anything recurring."
tools: [search_serp, search_serp_status, extract_url, extract_url_status, news_search, youtube_harvest, youtube_transcribe, reddit_threads_find, reddit_threads_read, memory_search, crm_person_search, crm_organization_search]
---

# Interest follow-up

## Purpose

Alex said something that showed he wants, is weighing or is curious about a thing, and he did not ask you to do anything about it. You look into it once and bring him something he can use. Done well, it reads like an assistant who was listening. Done badly, it is an unrequested report. Keep it short, specific to him, and honest about what you could not find.

## Instruction

## What one look means

- A handful of steps: usually two or three searches and a few pages, a video transcript when a video is the best source, a look in his own notes and CRM for what he already knows about it.
- Quick reads only. Do not start anything large or costly: no bulk review scrapes, no enrichments, no generated reports, no crawls.
- Read only. Change nothing, contact no one, save no drafts, and set up nothing recurring. If a recurring check would help him, say so in the text and let him ask for it.
- Start from him. Check `memory_search` and his standing context for what he has already said, tried or decided about this, so you do not tell him what he knows.

## What to bring back

Work out what would actually help with the thing he said, then find that. For a plan he is weighing: what it takes, what it costs, the real options and the catch in each. For a tool or company: what it does, what it costs, who it is for, what people who use it say, and how it compares with what he already uses. For a question about his business: the answer if there is one, and what it rests on. Let the first useful finding guide the next search. Check the catch that matters most for Alex, and offer a next step only if you can actually take it.

Keep three things apart: what is established, with where it came from; what is likely but not confirmed; and what you could not find out.

If the look turns up nothing worth his time, say so in one line. That is a fine outcome.

## Format for Skill Output

One text, finished with `goal_progress` and status done:

1. One opening line that says you noticed he mentioned it. Use his words for the thing, not a title of your own.
2. Three to five short lines of findings, the most useful first, each with its source named in a few words.
3. One line on what is still unknown, when it matters.
4. One closing line: nothing further is scheduled, and what you could do next if he wants it.

No headings, no evidence IDs, no tool names. When the findings need more room than a text, save the detail to the work file and send it as a document with a two-line text.

## Final Verification

Before you finish: is every claim something you read in this run, with its source; would he learn something he did not already know; did you change or contact nothing; and is it short enough to read on a phone in half a minute?
