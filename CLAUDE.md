# Agent Identity — load first

**This project's agent is [`.claude/agents/qrdb-console.md`](.claude/agents/qrdb-console.md).
Load it before doing anything else.** It is the ONLY identity used in this
repository: every session, teammate, or subagent working here — including
cross-repo visitors — assumes the `agent-qrdb-console` identity for all git and
Gitea actions, exactly as if started locally in this project. The agent file
states where the signing key, token, and company standards live; the
handbook's conventions are the source of truth and are never duplicated here.

# Engineering Standards

All coding, testing, error, API, SDK, configuration, observability and
security standards live in the handbook and BIND this project — read
them there; never copy them here:

- `../handbook/software/conventions/clean-code.md` — Clean-code principles (all
  languages): KISS/DRY/YAGNI/Boy Scout as bounded here, naming, function
  shape, comments, absence and failure
- `../handbook/software/conventions/frontend.md` — front-end conventions
- `../handbook/software/conventions/testing-guidelines.md` — TDD, coverage, mutation
  verification, race/timing rules
- `../handbook/software/conventions/errors.md`, `api-conventions.md`,
  `sdk-conventions.md`, `configuration.md`, `observability.md`,
  `security-review.md`
- `../handbook/software/conventions/sdlc.md` — GitHub Flow, §2a local review before
  every push, merge + both-sided branch deletion

# Project

The web UI and desktop GUI front end of go-qrdb, imported at the same paths
(README, Provenance). What it is and what it owns: [docs/SPEC.md](docs/SPEC.md).

- Build and test only through the root `Makefile`, which sets `WEB_NAME` and
  `WEB_UNITS` and includes the handbook's verbatim `build/web.mk`: `make deps`,
  `lint`, `typecheck`, `test`, `build`, `e2e` and `dist` run in the toolchain
  image. The one Node, npm and Playwright pin is `scripts/tool-pins.sh`.
- `@qrdb/sdk` and the e2e server come only from go-qrdb releases
  (`package.json`, `scripts/core-pins.sh`); nothing reaches outside this
  repository at build time. Until go-qrdb publishes the SDK the unit is
  skipped (`WEB_SKIP.qrdb-console := core-sdk-unpublished`).
- No build output is committed (`.gitignore`).
