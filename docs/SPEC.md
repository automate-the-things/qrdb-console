# qrdb-console SPEC

The requirements contract of qrdb-console: the web UI and desktop GUI of [go-qrdb](https://github.com/automate-the-things/go-qrdb). Format and rules: handbook `software/conventions/project-spec.md`.

## Features

| Feature | Status | Issue | Summary |
|---|---|---|---|
| standalone-build | in progress | #1 | The repository builds, lints, type-checks, tests and releases on its own, in the handbook web toolchain image, with a green CI Gate. Vector IDs, vector and series values, timestamps, tags and namespace widths are sent exactly as typed or refused. The data pages offer no range delete that only reads, refuse a blank compare number and an invalid field value, list every document, and make an index in the open database. The New Database wizard sends the cluster settings the user chose, asks for them only on the Raft backend, and a failed create can be corrected and sent again. Series and vector pages say when a list is cut, out of date or failed to load, and open the point that was chosen. The database Settings tab shows the compaction policy the server holds, and Save is refused until it was read. The log and RAG pages show only the answer for the open log, say when a load failed, and send the model and provider of a query. The log page drops an answer asked for before the log was opened again, and marks the list or head it still shows as old, with Retry, when a refresh failed. A server known to be a cluster keeps its Cluster group when its topology read fails, and an operator who may only rebalance sees Rebalance. A save on one connection does not hold the same-named database of another, a vector list that failed to refresh takes no further page until it is read again, and the log pages are hidden only when the server has no log service. |
