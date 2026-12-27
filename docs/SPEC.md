# qrdb-console SPEC

The requirements contract of qrdb-console: the web UI and desktop GUI of [go-qrdb](https://github.com/automate-the-things/go-qrdb). Format and rules: handbook `software/conventions/project-spec.md`.

## Features

| Feature | Status | Issue | Summary |
|---|---|---|---|
| standalone-build | in progress | #1 | The repository builds, lints, type-checks, tests and releases on its own, in the handbook web toolchain image, with a green CI Gate. Vector IDs, vector and series values, timestamps, tags and namespace widths are sent exactly as typed or refused. The data pages offer no range delete that only reads, refuse a blank compare number and an invalid field value, list every document, and make an index in the open database. The New Database wizard sends the cluster settings the user chose, asks for them only on the Raft backend, and a failed create can be corrected and sent again. Series and vector pages say when a list is cut, out of date or failed to load, and open the point that was chosen. The database Settings tab shows the compaction policy the server holds, and Save is refused until it was read. The log and RAG pages show only the answer for the open log, say when a load failed, and send the model and provider of a query. In a document's form fields, a whole number in a BIGINT or JSON field is saved as typed or refused, and a number too large or too small for a double is refused; other numbers in those fields, and every number in the JSON editor for a whole document, are rounded to the nearest value a double can hold. A collection's index results list only its own documents. |
