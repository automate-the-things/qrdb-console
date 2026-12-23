# Desktop GUI architecture

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-23
> Conflicts with this document are defects. Fix them here first.

The desktop application is the web UI in a native window. This document covers
what is different on the desktop. Everything both places share is in
[../gui/architecture.md](../gui/architecture.md).

## Problem

An operator at a desktop and a browser that reaches a remote server need the
same views. Two front ends would drift apart.

## Shape

One Svelte application, one SDK, two transports:

```
Svelte -> @qrdb/sdk (WailsClient) -> Wails IPC -> Go desktop shell
                                                    |        |
                                       embedded server    remote qrdbd
```

The connection profile decides which server the shell reaches. An embedded
server runs inside the application's process, alone or as a member of a Raft
cluster.

Alternatives rejected:

- **Two front ends**, for the reason above.
- **A server API for the GUI.** The browser uses the REST API that every client
  uses, and the desktop shell uses the server's client library.
- **A login screen.** Authentication is mTLS. A password would be a second and
  weaker way in.

## Boundaries

| Part | Where |
|---|---|
| Views, stores, wizards | `cmd/qrdb/frontend/` in this repository |
| Window, Go bindings, embedded server, build tags, decision to open a window | [go-qrdb](https://github.com/automate-the-things/go-qrdb) |
| `WailsClient` and `RestClient` | `@qrdb/sdk`, released by go-qrdb |

The front end relies on this from the shell:

- the SDK finds the Wails runtime, and `isDesktop()` is then true;
- the shell stores the connection profiles and opens the connections;
- the shell runs the embedded server and controls a local `qrdbd` process.

## Start

The desktop application goes from `loading` straight to `app`; it has no
`init`, `unseal`, `held` or `unauthenticated` state. `MainApp` then handles:

| Situation | Shown |
|---|---|
| no saved server | **Add Server** (`ConnectionManager`): create an embedded server, connect to a server, or redeem an invitation |
| server connecting or disconnected | "Not Connected" |
| server sealed | the signet and the Seal Manager |

`EmbeddedSetupWizard` creates and initializes an embedded server. Its steps are
in [../gui/architecture.md](../gui/architecture.md#setup-wizards).

## Trust boundaries

- The embedded server's data directory and barrier are on the operator's own
  machine.
- The desktop never receives a generated admin private key in the page. The
  shell saves the key to a local file and returns its path.
- The server decides every permission, as in the browser.

## Non-goals

- Password authentication.
- A server API that only the GUI can use.
- Opening share envelopes in the page. No screen does it; holders use the
  `qrdb` CLI.
