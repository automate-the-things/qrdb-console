# qrdb-console

The web UI and desktop GUI front end of [go-qrdb](https://github.com/automate-the-things/go-qrdb): one Svelte 5 app that runs in a browser against a `qrdbd` server and inside the go-qrdb desktop app. It reaches the server only through the go-qrdb TypeScript SDK, `@qrdb/sdk`.

- What it is, every feature and its status: [docs/SPEC.md](docs/SPEC.md)
- What is done and what remains: [ROADMAP.md](ROADMAP.md)
- Views, shell and test tiers: [docs/gui/](docs/gui/); desktop architecture: [docs/desktop-gui/](docs/desktop-gui/)

## Layout

| Path | Holds |
|---|---|
| `cmd/qrdb/frontend/` | The app, its unit tests and its Playwright suites |
| `docs/gui/`, `docs/desktop-gui/` | The UI's design, views and architecture |
| `Makefile`, `build/web.mk` | Every build and test target |
| `scripts/tool-pins.sh`, `scripts/core-pins.sh` | The Node, npm and Playwright pins; the pinned go-qrdb release |

The paths are the ones these directories have in go-qrdb, so a change written there applies here unchanged.

The desktop shell is not here: the Wails application, its Go bindings and display detection live in go-qrdb, which embeds the built frontend.

## Build

The targets are in the root `Makefile` and run in the toolchain image:

```sh
make docker-build-toolchain           # build the toolchain image
IN_IMAGE_NETWORK=bridge scripts/in-toolchain-image.sh "$(make -s toolchain-image)" make deps lint typecheck test build
```

`make deps` needs the network; the wrapper gives none by default. `make e2e` runs the Playwright suite and `make dist` packs `build/qrdb-console-<version>.tar.gz` with its `.sha256`.

`@qrdb/sdk` and the e2e server come only from pinned go-qrdb releases; nothing reaches outside this repository at build time. No build output is committed.

## Status

Alpha. `@qrdb/sdk` and the e2e server are pinned to go-qrdb v0.59.10-alpha (`cmd/qrdb/frontend/package.json`, `scripts/core-pins.sh`), and the app is built and tested here. There is no release yet.

## Provenance

Imported from go-qrdb at commit `def0c2ca9e23cd5955edbb5c2e660439a21e891f`. The history of these files before the import is in that repository.

## License

qrdb-console is dual-licensed:

- [AGPL-3.0](LICENSE). Whoever modifies qrdb-console and offers it over a network must offer its users the modified source.
- A [commercial license](LICENSE-COMMERCIAL.md) from Automate The Things, LLC. Contact licensing@automatethethings.com.

Third-party components are listed in [NOTICE](NOTICE).
