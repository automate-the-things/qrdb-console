# Web UI architecture

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-27
> Conflicts with this document are defects. Fix them here first.

The console is the graphical front end of qrdb: an encrypted, multi-tenant
database whose storage stays sealed until it is unsealed. Operators, security
officers, tenant admins and developers use it to see the state of a server and
to do their work on it.

## Shape

One Svelte application runs in two places: in a browser, served by a `qrdbd`
that was built with it, and in the desktop application. A default `qrdbd` build
does not contain it.

```
            Svelte views and stores
                      |
                  @qrdb/sdk
              getClient() -> Client
               /               \
        RestClient           WailsClient
             |                    |
      https to qrdbd        Wails IPC to the
        REST API             Go desktop shell
```

`getClient()` in the SDK detects the runtime and returns the client for it.
Views call the same `Client` services in both places, so a feature is written
once. Where the two differ, a view asks `isDesktop()`.

| | Browser | Desktop |
|---|---|---|
| Transport | HTTPS to the REST API | Wails IPC to the Go shell |
| First server | the one that served the page | none until a profile is added or an embedded server is created |
| Connection profiles | `localStorage` | stored by the Go shell |
| Embedded server, daemon control | no | yes |

## Boundaries

| Part | Where |
|---|---|
| Views, stores, router, styles, browser tests | this repository |
| `@qrdb/sdk` | [go-qrdb](https://github.com/automate-the-things/go-qrdb), as a release package |
| `qrdbd` and its REST API | go-qrdb |
| Desktop shell: window, Go bindings, embedded server | go-qrdb |

The console reaches the server only through `@qrdb/sdk`. The desktop side is
described in [../desktop-gui/](../desktop-gui/architecture.md).

## Application states

`App.svelte` picks one top-level state at start.

| State | When | Shown |
|---|---|---|
| `loading` | the console is starting | spinner |
| `init` | browser; the server is sealed and not initialized | `ServerInitWizard` |
| `unseal` | browser; the server is sealed and initialized | passphrase prompt, or how many Shamir share holders are needed; with no strategy reported, the prompt and the holder instructions both |
| `held` | browser; the node is unsealed but held by a cluster seal | the Seal Manager alone |
| `unauthenticated` | browser; the server that served the page answers the seal status with 401 | invitation redemption and retry |
| `app` | profiles are loaded | the shell, `MainApp` |
| `error` | start failed | the error |

- A browser first connects to the active profile's server, or to the page's
  own server, and reads its seal status. The desktop goes straight from
  `loading` to `app`, or to `error` when startup fails; `MainApp` handles
  missing profiles, connection errors and sealed servers.
- A sealed `qrdbd` does not serve the page. `init` and `unseal` therefore appear
  only when the page comes from somewhere else, such as the Vite dev server.
- A 403 on the seal status is a signed-in caller without that permission. The
  shell loads with the seal state unknown.
- When a saved external server is down, the shell still loads, so the user can
  pick another one. When the page's own server fails, the state is `error`.
- Shamir share holders submit their shares with the `qrdb` CLI; no screen does
  it. The unseal screen reads the seal status every 5 seconds and continues by
  itself once the server is unsealed; **Check again** reads it at once.

## Setup wizards

| Wizard | Sets up | Steps |
|---|---|---|
| `ServerInitWizard` | an uninitialized server, in the browser | barrier, officers (Shamir only), admin, applying, complete |
| `EmbeddedSetupWizard` | an embedded server, on the desktop | name, mode, discovery, barrier, officers, admin, summary, applying |
| `DatabaseWizard` | a database | name, storage, raft, sql, barrier, summary, creating, holders, complete |

A wizard leaves out the steps that do not apply. In a browser, the
database wizard offers its Raft steps only on a cluster of more than one node; a
single-node Raft server gets the single-node steps. The desktop does not know
the node count, so every Raft profile gets the Raft steps. In both, the Raft step
is part of the wizard only when the chosen storage backend is Raft.

## Shell

```
+------+-----------------------------------------------------------+
| rail | context bar: server / tenant / database · mode · signet   |
|      +-----------------------------------------------------------+
|      | page                                     | detail sheet   |
+------+-----------------------------------------------------------+
```

- **Rail**: the pages, grouped by job. It collapses to icons. On a narrow
  screen it is a drawer and sheets fill the screen.
- **Context bar**: the scope switcher (a breadcrumb whose database part is a
  menu, as is its server part when there is more than one server), the run
  mode, the command palette button, the theme switch and the signet.
- **Signet**: the seal state of the active server. It opens the seal sheet. A
  server without a barrier shows "Not encrypted" instead.
- **Command palette** (Ctrl-K, or Cmd-K on a Mac): goes to a page or a
  database, or runs a command, by name.
- **Detail sheet**: shows or edits one item beside its list, so the list stays
  in view. Dialogs are for confirmations.

## Router

Routes are URL hashes, so the server needs no route for a page. A link or a
reload opens the page, and back and forward work.

| Route | Page |
|---|---|
| `#/` | Home |
| `#/databases`, `#/databases/new`, `#/databases/volume-pools` | databases, the wizard, volume pools |
| `#/access/<page>` | `tenants`, `users`, `roles`, `groups`, `policies`, `factors`, `certificates`, `authorize` |
| `#/keys/<page>` | `seal`, `credentials`, `tenant` |
| `#/cluster`, `#/cluster/topology`, `#/cluster/rebalance` | cluster pages |
| `#/ops/<page>` | `backups`, `audit`, `metrics`, `embeddings`, `settings`, `daemon` |
| `#/me/permissions` | the caller's own permissions |
| `#/db/<name>/<tool>`, `#/t/<tenant>/db/<name>/<tool>` | a database tool; without `<tool>`, Data |

`?sheet=<name>` names the sheet open over the page.

## Information architecture

The rail groups the pages by job:

| Group | Pages |
|---|---|
| Home | Home |
| Data | the server's databases, New Database |
| Databases | Databases, Volume Pools |
| Access | Tenants, Users, Roles, Groups, Policies, Auth Factors, Certificates, Authorize |
| Keys and seal | Seal Manager, Credentials, Tenant keys |
| Cluster | Cluster, Topology, Rebalance; Raft servers only |
| Operations | Backups, Audit Log, Metrics, Embeddings, Settings; Daemon on the desktop with an external profile |
| You | My permissions |

- On connect the console probes the read routes of most pages. A page the server
  refuses is not offered, and an empty group is dropped. Auth Factors, Authorize,
  Metrics, Settings and Daemon are not probed.
- A caller who administers nothing gets Data and You, plus Tenant keys if the
  caller's role grants it.
- In a browser, a server whose topology shows one node or more counts as Raft.
  A server without the topology route (404 or 501) counts as standalone. When
  the topology is refused, a peers or rebalance report read that answers with a
  shard or node shows Raft too. Otherwise a failed read keeps the last known
  mode, or standalone when none is known.

An open database has one tab per tool: Data, Collections, Indexes,
Transactions, Batch, Watch, Leases, Locks, Time series, Vectors, RAG
(unless the server reports that it has none), Verifiable logs (when the server
has the log service), SQL browser (when the database has an SQL protocol enabled)
and Settings.

## Trust boundaries

- The server decides every permission. Hiding a page is a convenience, not a
  control.
- A browser authenticates with an mTLS client certificate in the TLS
  handshake. The browser never gives the console that private key, and the
  console has no login form.
- SDK calls that send a secret refuse an origin that is not https.
- Redeeming an invitation in a browser always goes to the server that served
  the page, so the token and the certificate request reach no other server.

## Non-goals

- A login form or a session of the console's own.
- Offline copies of server data.
- An API of its own: a missing operation is added to the server and the SDK
  first.
