# qrdb-console SPEC

The requirements contract of qrdb-console: the web UI and desktop GUI of [go-qrdb](https://github.com/automate-the-things/go-qrdb). Format and rules: handbook `software/conventions/project-spec.md`.

## Features

| Feature | Status | Issue | Summary |
|---|---|---|---|
| standalone-build | in progress | #1 | The repository builds, lints, type-checks, tests and releases on its own, in the handbook web toolchain image, with a green CI Gate. The New Database wizard sends the cluster settings the user chose, asks for them only on the Raft backend, and a failed create can be corrected and sent again. |
