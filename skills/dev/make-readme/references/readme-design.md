# Choosing a README approach

Read this reference when selecting section order, project-specific emphasis, or demonstrations. Use the reader's intended task to make the choices below; the tables are guidance, not mandatory sections.

## Reader questions and quality

| Quality | Question the README should answer | Evidence that informs the answer |
| --- | --- | --- |
| Clear identity | What is this, and who is it for? | Public interface, project description, owner intent |
| Recognizable value | What can I accomplish with it? | Representative uses and actual outputs |
| Understandable demonstration | What does using it look like? | Observed workflow, runnable example, inspected media |
| First success | How do I achieve one useful result? | Setup and one task, with expected output and test status |
| Reader fit | What requirements or limitations matter to me? | Compatibility, credentials, costs, license, current status |
| Easy navigation | Can I find the answer I need? | Reader priorities, distinct adoption paths, rendered structure |
| Credibility | What supports these promises? | Implementation, observed results, scoped benchmarks, limitations |
| Routes onward | Where do I learn more or get help? | Existing documentation and support destinations |

Establish the primary reader before deciding what comes first. Someone evaluating a visual app often needs a demonstration before setup. A developer already seeking a package may want a code example immediately. Contributors need a route to development instructions, without making every end user read them.

## Emphasis by project type

| Project | Give prominence to | Useful demonstration | Deeper material to link |
| --- | --- | --- | --- |
| Library or SDK | Integration task, minimal API use, compatibility | Input, runnable code, output | API reference and advanced examples |
| CLI or developer tool | Installation, common commands, workflow | Terminal transcript or short recording | Command reference and configuration |
| Visual application | Experience, actions, useful outcomes | Screenshot and one short task demonstration | Detailed feature and deployment guides |
| Orchestration platform | Components, responsibilities, work lifecycle, user control | One task from assignment through review to output | Architecture, adapters, governance, operations |
| Infrastructure service | Architecture, deployment, configuration, operation | Diagram and a small working setup | Operations, security, migrations, configuration reference |
| Research project | Question, method, scoped findings, reproducibility | Results figure and reproduction command | Paper, datasets, methodology, citation |
| Small utility | Exact purpose and immediate use | Input, command, output | Edge cases only when substantial |

For a hybrid project, give each meaningful audience a clear entry path. Explain the difference between open-source software, managed infrastructure, and a hosted service when the project offers more than one. Put mandatory credentials and material costs before readers invest in setup.

## Media choices

| Asset | Reader question | Selection criteria |
| --- | --- | --- |
| Screenshot | What does the interface or result look like? | Show a useful state, legible content, and relevant context |
| GIF or short video | What happens when I perform this action? | One coherent task with a visible result; caption the action |
| Diagram | How do these parts relate? | Explain a relationship necessary to understand use or operation |
| Code example | How do I invoke or integrate it? | Smallest complete useful example with explicit prerequisites |
| Sample output | What does success look like? | Real or clearly illustrative result that matches the example |
| Badge | What concise status can I verify? | Meaningful, current signal with a destination; avoid clutter |

Prefer a few informative assets. Branding can establish identity, but the reader still needs a concrete explanation and useful demonstration. A long video needs a short textual path for readers who cannot watch it.

When planning capture, specify the reader question, starting state, user action, visible result, required configuration, caption, and output location. Hide private data. Identify premium or optional features depicted so the quickstart does not promise a different experience.

## Links and section order

Use links to give readers a next action: try it, inspect an example, learn a concept, find a reference, troubleshoot, contribute, or ask for help. Distinguish installation from source development when they have different requirements. Label alternative starting paths by the reader's goal.

A useful starting arrangement is identity and value, demonstration, first success, fit and limitations, then deeper routes. Move fit constraints earlier when they determine whether trying the project is practical. Keep API catalogs, long setup variants, and detailed operations in linked documentation when they interrupt the main path.

## Studying examples

These repositories supplied the original design examples. Inspect their current READMEs when using them; their content and product claims may change.

- [Grok Build](https://github.com/xai-org/grok-build): study fast orientation and separation of installation from source development.
- [Paperclip](https://github.com/paperclipai/paperclip): study recognizable user situations and connecting capabilities to problems.
- [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view): study demonstrations tied to actions and a guided first session.
- [Browser Use](https://github.com/browser-use/browser-use): study explicit adoption paths and complete executable examples.

Choose only examples relevant to the current decision. Borrow the explanatory technique and adapt it to the project's evidence. These READMEs are not proof of another project's capabilities, and popularity is not proof that a layout serves its readers.

For platform mechanics, consult [GitHub's README guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes). For organizing deeper documentation around tutorials, how-to guides, reference, and explanation, consult [Diátaxis](https://diataxis.fr/) when that distinction helps route the reader.
