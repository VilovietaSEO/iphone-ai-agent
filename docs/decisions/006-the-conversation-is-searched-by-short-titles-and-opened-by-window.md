# 006. The conversation is searched by short titles and opened by window

## Context

The assistant could search its whole conversation with the owner, but a hit came back as a raw excerpt of both sides, and the only way to see more was to search again. A word that appeared in a long answer counted as a hit as much as one in the owner's own question, so results were noisy, and the assistant could not choose how much surrounding conversation to read.

The site guides the web builder writes solve the same problem for pages: a short overview, an index of titles and summaries, a query that matches words against those and returns a few pages, and a way to read a whole page.

## Decision

Search and reading are two steps, as with those guides.

An exchange is described by a short title from the owner's text and a one-line summary of the reply, both made by cutting the words already there. No model is called and nothing is stored beside the transcript. Search matches the query's words against titles first, summaries next and the full text last, and ranks in that order. A hit found only in the full text carries a short passage around it so the assistant can see why. The query is never echoed back.

A second tool opens an exchange by id with a size the assistant chooses: just that exchange, three either side, or ten either side. A window is held to a character budget and always includes the exchange asked for. Each result names the ids to read on from in either direction. The result is marked as quoted history, not instructions.

Matching is by words, with no embeddings.

## Consequences

The assistant can look at a small result, then pull as much or as little context as the question needs, without the conversation being put in front of it.

Matching by words misses synonyms: a search for "invoice" will not find "bill". The assistant can try other words. If that proves too weak, an index of meaning can be added behind the same two tools without changing them.

A title is the start of the owner's message, so a message that opens with filler is a poorer title. The full-text fallback keeps such an exchange findable.

The search result changed shape: it now carries a title and a summary in place of the two excerpts.
