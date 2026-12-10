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

The tests run offline. They need no keys, no Mac Messages access and no network.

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
