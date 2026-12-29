# qrdb-console

The web UI and desktop GUI front end of [go-qrdb](https://github.com/automate-the-things/go-qrdb).

| Path |
|---|
| `cmd/qrdb/frontend/` |
| `docs/gui/` |
| `docs/desktop-gui/` |

The paths are the ones these directories have in go-qrdb. Build output is not kept in this repository.

## Provenance

Imported from go-qrdb at commit `def0c2ca9e23cd5955edbb5c2e660439a21e891f`. The history of these files before the import is in that repository.

## Status

Alpha. It builds and tests from this repository, with `@qrdb/sdk` and the test server taken from go-qrdb releases. The desktop tests also need the Go shell from go-qrdb. How to build and test is in [docs/gui/engineering.md](docs/gui/engineering.md#build).

## License

qrdb-console is dual-licensed:

- [AGPL-3.0](LICENSE). Whoever modifies qrdb-console and offers it over a network must offer its users the modified source.
- A [commercial license](LICENSE-COMMERCIAL.md) from Automate The Things, LLC. Contact licensing@automatethethings.com.

Third-party components are listed in [NOTICE](NOTICE).
