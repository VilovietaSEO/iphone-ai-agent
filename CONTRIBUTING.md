# Contributing

Thanks for helping. The agent is small on purpose, so the best contributions are focused: one fix, one tool, one doc improvement.

## Run it locally

You need Node.js 24 or newer.

```sh
git clone https://github.com/VilovietaSEO/iphone-ai-agent.git
cd iphone-ai-agent
npm ci
npm test
```

The tests run offline. They need no keys, no Mac Messages access and no external network.

## Verify a browser change

Run the guest, desktop and permission tests first. Website checks use headless
browser contexts. Use a dedicated, unlocked Mac test account for native checks.
Keep its regular Safari or Chrome sessions closed before verifying readiness.

```sh
node --test harness/guest-program.test.mjs harness/computer-use.test.mjs harness/approval-adapter.test.mjs tools/verify-local-browser.test.mjs
node tools/verify-local-browser.mjs --native --browser safari --target test-session --preflight
```

Provision the dedicated test account with its own mode-0600 file at
`~/.config/iphone-agent/browser-test-lab.json`. Set `purpose` to
`iphone-agent-browser-test` and `account` to that account's macOS login name.
Preflight checks account identity, the active console, Accessibility and
browser availability, and reports how many windows it opened. Readiness
checks should report zero. Run it from the native graphical session.

On that dedicated account, omit `--preflight` to exercise the two loopback
form cases in one window. The report requires an independent submit receipt
for each case and confirmation that the window and server closed.

## Before you open a pull request

- Open an issue first for anything larger than a small fix, so we can agree on the shape.
- Keep the change to one thing. Add or update a test next to the file you changed.
- When a failed feature needs a dependency, make the repair reproducible in the same change. Record Node dependencies in the manifest and lockfile, pin any Python dependencies in the owning project's requirements and install them into that project's environment, and use the locked Playwright CLI to fetch the required browsers. Add a readiness probe and an installer repair for required Mac runtimes or command-line tools. Exercise the normal setup with the dependency missing and rerun the feature after setup.
- Run `npm test` and make sure it passes.
- Add one line under `## [Unreleased]` in `CHANGELOG.md`, written for a person who uses the agent.
- Nothing specific to your own machine, accounts, phone numbers or names belongs in the repository.

## What makes a good first change

Look for issues labelled [good first issue](https://github.com/VilovietaSEO/iphone-ai-agent/labels/good%20first%20issue). Documentation fixes, a missing test, or a clearer error message are all welcome.

## Security

Do not open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).

## License

By contributing you agree that your contribution is covered by the repository's [LICENSE](LICENSE).
