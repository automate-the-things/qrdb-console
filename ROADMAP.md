# qrdb-console roadmap

> **Status: REFERENCE** · Last verified: 2026-12-23
> What is complete and what remains in qrdb-console, in delivery order. Features and their requirements: [docs/SPEC.md](docs/SPEC.md).

## Mission

Give go-qrdb operators, tenant administrators and data users one graphical console, in a browser and in the go-qrdb desktop app.
It builds, tests and releases from this repository alone, against pinned go-qrdb releases.

## Milestones

No milestone is open yet.

## Complete

Nothing is complete yet: the repository has no release.

## Now

- **standalone-build** — the UI installs, lints, type-checks, tests and builds here against a pinned `@qrdb/sdk` — [#1](../../issues/1) — open
- **standalone-build** — the P1 review findings of the first build slice fixed — [#4](../../issues/4) — in review

## Next

Each line below is code already on main that the standalone build gates: once its Playwright specs pass here, the first release ships it.

- **app-shell** — startup states, hash routes, rail and command palette gated here — [#1](../../issues/1) — blocked: standalone-build
- **server-connections** — server profiles, embedded server and invitation redeem gated here — [#1](../../issues/1) — blocked: standalone-build
- **server-initialization** — the initialization and embedded-server wizards gated here — [#1](../../issues/1) — blocked: standalone-build
- **seal-and-keys** — Seal Manager, recovery holders, credentials and tenant keys gated here — [#1](../../issues/1) — blocked: standalone-build
- **home-dashboard** — Home gated here — [#1](../../issues/1) — blocked: standalone-build
- **cluster-operations** — members, join, compaction, topology and rebalance gated here — [#1](../../issues/1) — blocked: standalone-build
- **tenant-management** — tenant lifecycle and detail gated here — [#1](../../issues/1) — blocked: standalone-build
- **access-control** — users, roles, groups, policies, factors and certificates gated here — [#1](../../issues/1) — blocked: standalone-build
- **database-management** — databases, protocols, database seal and volume pools gated here — [#1](../../issues/1) — blocked: standalone-build
- **data-workspace** — the key-value and data tool tabs gated here — [#1](../../issues/1) — blocked: standalone-build
- **time-series-and-vectors** — the Time Series and Vectors tabs gated here — [#1](../../issues/1) — blocked: standalone-build
- **rag-and-embeddings** — the RAG tab and Embeddings page gated here — [#1](../../issues/1) — blocked: standalone-build
- **verifiable-logs** — the Verifiable Logs tab gated here — [#1](../../issues/1) — blocked: standalone-build
- **sql-browser** — the SQL Browser tab gated here — [#1](../../issues/1) — blocked: standalone-build
- **operations** — backups, audit log, metrics and settings gated here — [#1](../../issues/1) — blocked: standalone-build

## Later

- **docs-match-main** — the SPEC, feature folders, README, reference and operator guides describe what main does today — [#12](../../issues/12) — open

Nothing is planned beyond the features above.

## Future

Nothing is accepted beyond the features above.

## Dependencies

- Upstream: go-qrdb, for the `@qrdb/sdk` package and the `qrdbd` server release asset. Pinned: v0.59.10-alpha, for both `@qrdb/sdk` (`cmd/qrdb/frontend/package.json`) and the `qrdbd` server asset (`scripts/core-pins.sh`).
- Downstream: the go-qrdb desktop app embeds the built frontend.
- Standards watch: none; the console implements no draft standard.
