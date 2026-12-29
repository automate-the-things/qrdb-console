# Web UI engineering

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-29
> Conflicts with this document are defects. Fix them here first.

How the front end in `cmd/qrdb/frontend/` is built, styled and tested. The
shape of the application is in [architecture.md](architecture.md).

## Stack

| Technology | Version | Use |
|---|---|---|
| Svelte | 5 | components and runes (`$state`, `$derived`, `$effect`) |
| TypeScript | 5.7 or later | all code outside markup |
| Vite | 6 | dev server, production bundle, preview server |
| Tailwind CSS | 4 | utilities over the design tokens |
| daisyUI | 5 | components of the views not yet moved to `src/components/ui` |
| `@lucide/svelte` | | icons |
| ECharts | 6 | the time series chart (`TimeSeriesChart.svelte`) |
| Playwright | 1.66 | unit and browser tests |

`package-lock.json` holds the exact versions of these packages. `package.json`
names the [go-qrdb](https://github.com/automate-the-things/go-qrdb) release
whose npm tarball is `@qrdb/sdk`. `scripts/tool-pins.sh` pins Node, npm and
Playwright. `scripts/core-pins.sh` pins the go-qrdb server release for the
tests that need a server. CI downloads that release for its end-to-end job,
which runs the mocked and the real API tests.

## Source layout

| Path in `cmd/qrdb/frontend/` | Content |
|---|---|
| `src/App.svelte` | root component and application states |
| `src/views/` | pages: `home/`, `admin/`, `keys/`, `cluster/`, `ops/`, and `user/` for the database tools and My permissions |
| `src/components/shell/` | rail (`railGroups()` in `nav.ts` builds its page groups; `RailServer.svelte` adds the server's databases and New Database), context bar, scope switcher, command palette, seal sheet |
| `src/components/ui/` | the shared component set |
| `src/components/` (rest) | parts of the views, wizards and connection forms |
| `src/stores/` | shared state |
| `src/lib/router/` | hash routes |
| `src/styles/design-tokens.css` | design tokens |
| `api-routes.ts` | request paths the UI sends to the server |
| `ui-gallery.html` | page that shows the shared components |

`api-routes.ts` is the one list of API path prefixes. The Vite proxy forwards
them, and the mocked tests refuse any of them that has no mock.

## Stores

| Store (`src/stores/*.svelte.ts`) | State |
|---|---|
| `connection-manager` | connection profiles, their state, and which admin pages the server allows |
| `identity` | caller's username, tenant, roles and permissions; nothing fills it, so its readers see no identity |
| `navigation` | current page, database and tool |
| `database` | database list and selection |
| `database-wizard` | steps and values of the New Database wizard |
| `setup-wizard` | barrier choice of `ServerInitWizard`; `EmbeddedSetupWizard` keeps its own |
| `seal` | seal state, share progress, officers |
| `daemon` | local `qrdbd` process: status, PID, log |
| `watch` | active watches and a bounded event buffer |
| `toast` | notifications |
| `theme` | light or dark |

`setup-wizard` also defines a step flow (`welcome` to `complete`). No component
renders it; the setup wizards that run are in
[architecture.md](architecture.md#setup-wizards).

### Persistence

| Key | Storage | Content |
|---|---|---|
| `qrdb:profiles:v1` | `localStorage` | connection profiles, browser only |
| `qrdb:active-profile:v1` | `localStorage` | active profile, browser only |
| `qrdb-theme` | `localStorage` | theme |
| `qrdb.noRevisionDatabases.v2` (`src/lib/revisionSupportCache.ts`) | `sessionStorage` | databases whose store keeps no revisions |

On the desktop the Go shell stores the profiles.

## Database wizard request

The database wizard keeps UI-only state, such as the engine choice, that the
create call does not take. The server refuses unknown JSON fields, so the
wizard sends only the fields the call accepts. It sends `replicas`,
`dedicatedWal` and `raft` for the Raft backend only.

- The barrier is off by default. It needs a File or Pebble backend with a data
  directory of the database's own, set in the storage step.
- A barrier passphrase is entered twice and stays in the wizard's store only
  until the request is built: `takeBarrierPassphrase` returns it and clears it.
  Leaving the wizard clears it too. It is never logged, and the summary shows
  only that it is set.
- A Shamir barrier takes M of N whole numbers, 2 <= M <= N <= 255. The server
  decides whether it can build one, and the wizard shows its refusal.
- After a Shamir create, the holders step enrols exactly N holders, then
  **Initialize** calls `officers.initializeDatabaseShamir`. A user who leaves
  before that finishes in `DatabaseHoldersPanel`, which treats a Shamir barrier
  without `initializedAt` as pending. A database with more than N holders
  cannot be initialized until the extra ones are removed.
- No share, envelope or holder key passes through the page.

`database-wizard-barrier-passphrase` and `wizard-shamir` cover these rules in
the mocked tier.

## Design system

The console serves platform operators, security officers, tenant admins and
developers. It must show at a glance whether the system is sealed, healthy and
in quorum, and what needs a person's action.

### Direction

The theme is a vault's ledger room: cool mineral surfaces, careful
typesetting and one material accent, the seal. The one visual risk is the
**signet** in the context bar, a small round mark that shows the seal state of
the active server:

- a verdigris ring with an open centre: unsealed;
- a wax-red filled disc: sealed;
- a ring of arcs, one per share needed, with the received ones in brass: a
  ceremony waiting for quorum;
- a dashed pewter ring: the state is not known yet.

Everything else is quiet and dense enough for operators.

### Tokens

Tokens are CSS custom properties in `src/styles/design-tokens.css`, the one
source of truth. `data-theme` on `<html>` alone selects the theme: `dark`
(default) or `light`. `prefers-color-scheme` is not consulted. Colours are
written in oklch, with the hex value in a comment.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--basalt` | #1A2024 | #EEF0EE | app background |
| `--felt` | #232B30 | #FFFFFF | panels, sheets, the rail |
| `--pewter` | #3A454C | #CDD3D0 | dividers, panel borders |
| `--outline` | #6E7D84 | #7F8A85 | input and control outlines |
| `--bone` | #E6E3DA | #1D2428 | primary text |
| `--lichen` | #98A39B | #5F6B66 | secondary text |
| `--verdigris` | #4FA595 | #2F7F71 | primary action, focus, unsealed |
| `--wax` | #B8443D | #A23731 | sealed, destructive, errors |
| `--brass` | #C9A55A | #8C6A1F | warnings, needs action |

- `--verdigris-fg`, `--wax-fg` and `--brass-fg` are the same hues for text and
  icons. `--on-verdigris`, `--on-wax` and `--on-brass` are for text on a fill.
- Contrast on basalt and felt, in both themes: primary text at least 7:1,
  secondary text at least 4.5:1, control outlines at least 3:1.
- `--series-1` to `--series-6` are the ordered colours for data series. No
  engine has its own colour.

### Type

- UI face: Schibsted Grotesk, variable. Data face: IBM Plex Mono, only for
  keys, SQL, JSON, hashes, revisions and fingerprints. Both are bundled, so
  the UI works offline.
- Sizes: 12, 14 (body), 16, 20, 24 and 29 px. Line height is 1.45 for body
  text and 1.2 for titles. Weights are 400, 500 and 650.
- Figures are tabular in every table, metric and counter.
- Sentence case everywhere. No all-caps labels and no ad-hoc text sizes.
- Lines of text stay under 80 characters (`--measure`).

### Space, shape and motion

- Space steps: 4, 8, 12, 16, 24, 32 and 48 px.
- Radius: 4px for controls, 8px for panels, sheets and the frame of a table,
  round for the signet and dots.
- Depth comes from the step between basalt and felt, and from 1px borders. The
  one shadow (`--shadow-float`) is for floating layers: sheets, dialogs, menus,
  toasts and the command palette.
- Motion: 150ms for a state change, 220ms for a sheet, none under
  `prefers-reduced-motion`.

### Components

`src/components/ui` exports one of each: Button, ConfirmDialog, EmptyState,
Field, IconButton, Menu, SegmentedControl, Select, Sheet, Signet, Skeleton,
StatusDot, Table, Tabs, TextInput, Toast and Toggle.

- New and changed views use these. They add no raw `<table>`, daisyUI
  `modal`, `card bg-base-200` or inline `style=`.
- A sheet is for viewing and editing one item. A dialog is for confirming a
  destructive or irreversible action, and it names exactly what happens.
- Icons come from `@lucide/svelte`. Every icon-only control has an accessible
  name.

The move is not finished. Some views still use daisyUI markup and the older
`ConfirmModal`, `FormModal`, `CrudTable` and `DataTable` components. daisyUI
takes its colours from the tokens, and is removed once nothing uses it.

### Writing

- Name things by what users do: "Activate user", "Approve join request".
- Button text is the action, and the toast uses the same verb.
- An error says what happened and how to fix it, without an apology.
- An empty state says what to do first and offers that action as a button.

### Quality floor

Every changed view meets WCAG 2.2 AA, has visible focus (a 2px verdigris
outline) and a keyboard path for every action, respects reduced motion, and is
checked in both themes and at mobile width. Its Playwright specs and its rows
in [api.md](api.md) change with it.

## Build

The root `Makefile` sets the unit and includes `build/web.mk`, which holds the
targets. Run them in the toolchain image, which needs Docker:

```sh
make docker-build-toolchain
IN_IMAGE_NETWORK=bridge scripts/in-toolchain-image.sh \
  "$(make -s toolchain-image)" make deps lint typecheck test build
```

Each run gets a new copy of the checkout, and the copy is deleted at the end.
So put `deps` in the same run as the targets that need it. Do not expect
`dist/`, the release files or an updated `package-lock.json` in your checkout.
To get the release files, use `make dist-tar`, which writes them to standard
output:

```sh
IN_IMAGE_NETWORK=bridge scripts/in-toolchain-image.sh "$(make -s toolchain-image)" \
  make -s deps dist-tar VERSION=0.0.0 | tar -xf - -C build
```

| Target | Result |
|---|---|
| `make deps` | installed dependencies |
| `make lint`, `make typecheck` | ESLint, `svelte-check` |
| `make test` | unit tests |
| `make build` | production bundle in `cmd/qrdb/frontend/dist/` |
| `make e2e` | the mocked, then the real API tests; needs the network to download the browsers, and the [go-qrdb server](#tests) |
| `make dist VERSION=<x.y.z>` | release tarball and its SHA-256 file in `build/` |
| `make dist-tar VERSION=<x.y.z>` | the two release files as one tar stream on standard output |
| `make lock` | updated `package-lock.json`; needs the network |

For interactive work, install the Node and npm versions that
`scripts/tool-pins.sh` pins. Then run `npm ci` and `npm run dev` in
`cmd/qrdb/frontend/`. The dev server uses port 5173, or the next free port, and
forwards API calls to `QRDB_PROXY_TARGET` (default `https://localhost:63002`).
If the server requires a client certificate, set `QRDB_PROXY_CLIENT_TLS_DIR` to
a directory that holds `client.crt` and `client.key`. The dev server speaks
plain http unless `QRDB_VITE_TLS_CERT` and `QRDB_VITE_TLS_KEY` are both set.
They hold PEM text, not file paths. SDK calls that carry a secret refuse an http
origin.

## Tests

| Tier | Config | Tests | Backend | Run in `cmd/qrdb/frontend/` |
|---|---|---|---|---|
| Unit | `playwright.unit.config.ts` | `src/**/*.test.ts` | none | `npm test` |
| Mocked | `playwright.config.ts` | `e2e/` | mocks | `npm run build && npx playwright test` |
| Real API | `playwright.real.config.ts` | `e2e/real-backend/` | `qrdbd`, mostly called without the UI; `database-etcd-real` and `embeddings-real` open the built app | `npm run build && npm run test:e2e:real` |
| DOM | `playwright.dom.config.ts` | `e2e/dom/` | `qrdbd`, driven through the UI | `npm run test:e2e:dom` |
| Desktop | `playwright.desktop.config.ts` | `e2e/desktop/` | the Go shell under `wails dev` | `npx playwright test --config=playwright.desktop.config.ts` |

`make test` runs the unit tier. `make e2e` runs `npm run e2e`: the build, the
mocked tier, then the real API tier. No Make target runs the DOM or the desktop
tier. The real API and DOM tiers need `qrdbd`, and the real API tier also needs
`qrdb`. Name the binaries in `QRDBD_BIN` and `QRDB_BIN`, or unpack the pinned
go-qrdb server release and set `CORE_SERVER_DIR` to the directory you unpacked it
in and `CORE_SERVER_ASSET` to the archive's file name. With neither, the tests
fail. `make e2e` sets those two itself, to `.core/server` and the pinned archive,
but only CI unpacks the archive there: elsewhere, unpack it first or set
`QRDBD_BIN` and `QRDB_BIN`. The desktop tier needs the Go shell, which is
`cmd/qrdb` in [go-qrdb](https://github.com/automate-the-things/go-qrdb), with this
front end placed at `cmd/qrdb/frontend`, so it cannot run from this repository
alone.

### Mocked tier

`vite preview` serves the production bundle over https with a certificate made
for the run (`playwright.tls.ts`). `npm run e2e` builds the bundle first. If you
start Playwright another way, it refuses to run when `dist/` is missing or older
than its inputs (`playwright.bundle.ts`).

`make e2e` downloads the browsers. Outside the toolchain image, run
`npx playwright install --with-deps` once before `npm run e2e`.

Tests of this tier that open a page extend `test` from
`e2e/fixtures/api-guard.ts`, which fails a test that sends an API request no
mock answers. Ports are chosen free for each run;
`PLAYWRIGHT_PORT` and `PLAYWRIGHT_PROXY_PORT` pin them.

### DOM tier

One worker runs against the Vite dev server on `https://localhost:5273`, which
forwards API calls to `https://127.0.0.1:63012`. Each spec starts its own
server with a fixture from `e2e/dom/fixtures/`, except `ui-components`, which
starts none.

`dom-daemon.ts` starts one `qrdbd` with `startDaemon(options)`. `stopDaemon`
stops it and `waitForHealthy` waits for it.

| Option | Effect |
|---|---|
| `seal` | `none` (no seal), `none-committed` (seal with strategy `none`), `passphrase` or `shamir` |
| `shamirThreshold`, `shamirTotal` | shares needed and issued, 2 and 3 by default |
| `mode` | `raft` (single node, default) or `standalone` |
| `sm` | `mvcc`, for specs that need revisions or row locks; not with `standalone` |
| `tlsClientAuth` | `none` or `request`, so officers can present certificates; the default is `none`, or `request` with `tenantAdmin` or `tenantUser` |
| `corsOrigins` | origins allowed to call the server directly |
| `volumePools` | named directory volume pools; needs a seal other than `none` |
| `dekKeyDir` | an empty key directory for the software key-wrap provider |
| `tenantAdmin` | turns authentication on and makes the UI a tenant's admin; needs a seal other than `none` |
| `tenantUser` | as `tenantAdmin`, but the UI is a plain user of the tenant |

`dom-cluster.ts` starts a Raft cluster with `startCluster(nodeCount, options)`,
three nodes by default, and ends it with `stopCluster`. Its options are `seal`
(`none` or `passphrase`) and `sm`.
