# qrdb-console

The web UI and desktop GUI front end of [go-qrdb](https://github.com/automate-the-things/go-qrdb): one Svelte 5 app that runs in a browser against a `qrdbd` server and inside the go-qrdb desktop app. It reaches the server only through the go-qrdb TypeScript SDK, `@qrdb/sdk`.

- What it is, every feature and its status: [docs/SPEC.md](docs/SPEC.md)
- What is done and what remains: [ROADMAP.md](ROADMAP.md)
- Views, shell and test tiers: [docs/gui/](docs/gui/README.md); desktop architecture: [docs/desktop-gui/](docs/desktop-gui/architecture.md)

## Layout

| Path | Holds |
|---|---|
| `cmd/qrdb/frontend/` | The app, its unit tests and its Playwright suites |
| `docs/gui/`, `docs/desktop-gui/` | The UI's design, views and architecture |
| `Makefile`, `build/web.mk` | Every build and test target |
| `scripts/tool-pins.sh`, `scripts/core-pins.sh` | The Node, npm and Playwright pins; the pinned go-qrdb release |

The paths are the ones these directories have in go-qrdb, so a change written there applies here unchanged.

The desktop shell is not here: the Wails application, its Go bindings and display detection live in go-qrdb, which embeds the built bundle.

## Build

Every target runs in the toolchain image, through the root `Makefile`:

```sh
make deps typecheck lint test build   # install, check and build
make e2e                              # Playwright against a pinned go-qrdb server
make dist                             # build/qrdb-console-<version>.tar.gz and its .sha256
```

`@qrdb/sdk` and the e2e server come only from pinned go-qrdb releases; nothing reaches outside this repository at build time. No build output is committed.

## Status

Alpha. The app's unit is skipped on main (`WEB_SKIP` in the `Makefile`, reason `core-sdk-unpublished`) until `@qrdb/sdk` and the server are pinned to a go-qrdb release that publishes them, so the targets above do not yet build or test the app. There is no release yet.

## Provenance

Imported from go-qrdb at commit `def0c2ca9e23cd5955edbb5c2e660439a21e891f`. The history of these files before the import is in that repository.
