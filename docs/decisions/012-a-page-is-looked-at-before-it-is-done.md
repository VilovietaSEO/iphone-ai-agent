# 012. A page is looked at before it is done

## Context

The page-building skills told the assistant to open the preview with `extract_url`, take a screenshot and look at it with `view_image`. That did not work. `extract_url` returns a screenshot as an image inside its result, which the assistant's MCP client does not pass to the model, and `view_image` takes an https address, which a screenshot does not have. A page could be called finished having been looked at by no one.

## Decision

The assistant gets one tool, `page_preview_check`, that renders the page in the Mac's own Chrome at phone and desktop widths in light and dark, measures it, and shows the screenshots to the model together with the design the owner asked for. Measured faults are reported as facts. What the model sees is reported separately. A page is clean only when both are empty and the screenshots were actually looked at.

The rule to run it after every deploy is written once and placed in the standing context and the plain prompt, and it says it holds whatever the request says. The tool is offered from the first round with no skill, so the rule is always followable, as the connections overview is.

Chrome was chosen over the MCP Scraper browser tools and `extract_url` because it already runs on the Mac for documents, it needs no credits and no session, and its screenshots can be handed to the model directly. It is driven through its pipe, not a library, which keeps the install unchanged.

## Consequences

A deploy costs a few more seconds and one more model call with up to four images.

The check cannot press keys or tap, so those, and anything behind a sign-in, are reported as not checked. The model's judgment of a design can be wrong in either direction; the measured part cannot.

The assistant can still skip the call. The rule and the tool's presence make the right call the obvious one, and nothing forces it.

A Mac with no Chrome gets an honest error, and the assistant is told to say the page was not looked at.
