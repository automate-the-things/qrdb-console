# qrdb-console SPEC

The requirements contract of qrdb-console: the web UI and desktop GUI of [go-qrdb](https://github.com/automate-the-things/go-qrdb). Format and rules: handbook `software/conventions/project-spec.md`.

## Features

| Feature | Status | Issue | Summary |
|---|---|---|---|
| standalone-build | in progress | #1 | The repository builds, lints, type-checks, tests and releases on its own, in the handbook web toolchain image, with a green CI Gate. The database Settings tab shows the compaction policy the server holds, and Save is refused until it was read. |
