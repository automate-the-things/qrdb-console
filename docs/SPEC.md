# qrdb-console SPEC

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-23
> Conflicts with this document are defects. Fix them here first.

## Purpose

qrdb-console is the graphical front end of [go-qrdb](https://github.com/automate-the-things/go-qrdb): one Svelte 5 single-page app (`cmd/qrdb/frontend/`) that runs in a browser against a `qrdbd` server and inside the go-qrdb desktop app.
It sits above the go-qrdb TypeScript SDK (`@qrdb/sdk`) and reaches the server only through it: REST in a browser, Wails IPC on the desktop.
Its users are operators and tenant administrators who manage a qrdb server, and users who browse and edit the data in their databases.

## Boundaries

- Owns the web UI source, its unit and Playwright suites, and the built bundle released as `qrdb-console-<version>.tar.gz`.
- Never talks to the server except through `@qrdb/sdk`; it has no GUI-only API and no privileged route.
- Never authenticates with a password: identity is the mTLS client certificate.
- Does not own the TypeScript SDK, the server or its REST API: go-qrdb owns them, and this repository takes them only as pinned go-qrdb releases.
- Does not own the desktop shell: the Wails v2 application, its Go bindings, display detection and the `desktop` build tag live in go-qrdb, which embeds the built frontend.
- Offers no page the server refuses the caller, and no control the server has no route for.

## Features

| Feature | Status | Requirements | Detail |
|---|---|---|---|
| standalone-build | in progress | The repository installs, lints, type-checks, unit-tests and builds the UI on its own, in the toolchain image, through the root `Makefile`. `@qrdb/sdk` and the e2e server come only from pinned go-qrdb releases. The Playwright tiers that need a server run against a pinned release binary. A tagged release publishes the bundle with its sha256. | #1 |
| docs-match-main | planned | The SPEC statuses, every `docs/<feature>/` folder, the README, the API and SDK reference and the operator guides describe what main does today. | #12 |
| app-shell | in progress | In a browser, startup routes by the server's state: initialize, unseal, held by a cluster seal, certificate required, or the app. Every page has a hash route that survives a reload and follows back and forward. The rail groups the pages, hides a page the server refuses, and becomes a drawer on narrow screens. Ctrl-K or Cmd-K opens a command palette. | [gui/](gui/) |
| server-connections | in progress | The user keeps a list of server profiles and switches between them. On the desktop a profile is an embedded in-process server or an external `qrdbd`, whose local daemon can be started and stopped. An invitee redeems an invitation for a client certificate. | [desktop-gui/](desktop-gui/) |
| server-initialization | in progress | A wizard initializes a server that was never initialized: barrier mode (none, passphrase or Shamir), Shamir share holders, first admin. On the desktop a wizard creates an embedded server: standalone or clustered, Raft discovery, barrier. | [desktop-gui/](desktop-gui/) |
| seal-and-keys | in progress | The Seal Manager initializes, seals and unseals the barrier, changes its passphrase and releases a cluster seal. For a Shamir barrier it enrols and revokes share holders, shows who has claimed and starts a rekey; holders claim and submit their shares outside this UI. It manages recovery keys and holders. Credentials stores, reveals, rotates and deletes named credentials. Tenant keys shows, rotates, retires and rewraps a tenant's data keys. | [gui/](gui/) |
| home-dashboard | in progress | Home shows server health, seal state, shard quorum, version and capabilities. It lists what needs action: unsealing, lost quorum, join requests, pending users and failed backups. | [gui/](gui/) |
| cluster-operations | in progress | In Raft mode only: members (add, observer, promote, drain, remove, leadership transfer, snapshot), join tokens and join requests, node compaction, shard topology (start, stop, state hashes) and rebalancing. | [gui/](gui/) |
| tenant-management | in progress | Create, edit, suspend, disable, activate and delete tenants; list and reconcile deleted tenants. A tenant's detail view edits quotas, entitlements, trust anchors and, for the caller's own tenant, delegation policies. A tenant's barrier is initialized, sealed and unsealed, and its share holders managed, from the Tenants page. | [gui/](gui/) |
| access-control | in progress | Manage users and invitations, roles (with the built-in role reconcile), groups, ABAC policies, auth factors and client certificates. An authorize inspector answers whether a caller may act. Every user sees their own permissions. | [gui/](gui/) |
| database-management | in progress | Create databases with a wizard, drop and configure them, toggle the MySQL and PostgreSQL wire protocols, and configure the etcd API. A barrier database is sealed and unsealed, and its Shamir holders managed, from its detail view. Volume pools are created, edited and deleted. | [gui/](gui/) |
| data-workspace | in progress | An open database has one tab per tool: key-value explorer (revisions, read consistency, write mode, compare-and-swap), collections, indexes, transactions, batch, watch, leases, row locks and settings. | [gui/](gui/) |
| time-series-and-vectors | in progress | The Time Series tab writes, queries and aggregates series and sets retention. The Vectors tab manages namespaces and indexes and searches them. A vector index's GPU state is not shown until the server reports it. | [gui/](gui/) |
| rag-and-embeddings | in progress | The RAG tab ingests, lists, queries and deletes documents, and says when RAG is not configured. The Embeddings page lists the provider's models and embeds text, and says when no provider is configured. | [gui/](gui/) |
| verifiable-logs | in progress | The Verifiable Logs tab creates logs, appends and reads entries, checks inclusion and consistency proofs, signs heads, rotates the head-signing key and expires bodies. | [gui/](gui/) |
| sql-browser | in progress | A database with MySQL or PostgreSQL enabled shows a SQL Browser tab that runs queries against it. Per-table SQL privileges are not offered until the server has a route for them. | [gui/](gui/) |
| operations | in progress | Create, verify, restore and delete backups. Filter the audit log and verify its chain. Chart server metrics. Settings shows the connection, server state and version, and sets the appearance. | [gui/](gui/) |

Every row except docs-match-main is `in progress`, none `shipped`, while the unit is skipped (`WEB_SKIP` in the root `Makefile`): the code is here, but nothing in this repository builds, tests or releases it yet.

## Interfaces

- Consumes `@qrdb/sdk` (`getClient()`; `RestClient` in a browser, `WailsClient` on the desktop): [desktop-gui/](desktop-gui/).
- Offers hash routes as its URL surface (`#/access/users`, `#/keys/seal`, `#/t/<tenant>/db/<name>/<tool>`): [gui/](gui/).
- Publishes the built bundle as `qrdb-console-<version>.tar.gz` with its `.sha256` on a `v*` tag.
- Exposes no SDK, CLI or API of its own; the CLI is go-qrdb's ([desktop-gui/](desktop-gui/)).

## Release criteria

No release-candidate milestone is open yet. The first release candidate needs:

- The unit no longer skipped: `@qrdb/sdk` and the e2e server pinned to a go-qrdb release that publishes them.
- `make lint`, `typecheck`, `test` and `build` green in the CI Gate.
- The mocked Playwright tier green, and the real-backend tiers green against the pinned server.
- A `v*` tag that publishes `qrdb-console-<version>.tar.gz` with its sha256.
- The P1 review findings tracked in #4 fixed.
