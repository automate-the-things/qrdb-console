# Desktop GUI use of the shell API

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-23
> Conflicts with this document are defects. Fix them here first.

On the desktop the console calls the same `Client` of `@qrdb/sdk` as in the
browser. `WailsClient` passes each call to the Go desktop shell over Wails IPC.
The shell and its bindings are specified in
[go-qrdb](https://github.com/automate-the-things/go-qrdb). The operations each
screen uses are in [../gui/api.md](../gui/api.md).

There is no server API for the GUI. A desktop user can do what the certificate
in the connection profile allows, and no more.

## Services only the desktop has

| Service | Used for | Screen in `cmd/qrdb/frontend/src/` |
|---|---|---|
| `connectionManager` | save, open, close and select server profiles | `stores/connection-manager.svelte.ts` |
| `embeddedServer` | read and clear the saved embedded configuration | `components/EmbeddedServerPanel.svelte` |
| `daemon` | start, stop and restart a local `qrdbd`, and read its log | `components/admin/DaemonPanel.svelte` |

In a browser the profile store uses `localStorage` in place of
`connectionManager`.

## Where the two clients differ

| Operation | Browser | Desktop |
|---|---|---|
| `batch.importFile` | not offered; the file's content is sent with `importContent` | reads a path on this machine |
| `invitations.redeem` | always to the server that served the page | to the server, transport and CA file the user enters |
| `ceremony.initialize` with a generated admin key | the wizard shows no key | the shell saves the key to a file and returns `adminKeyPath` |

## External server profile

`AddServerForm.svelte` saves an external profile with one of these transports.
The address is filled in and can be changed.

| Transport | Default address |
|---|---|
| gRPC (default) | `localhost:63003` |
| REST | `https://localhost:63002` |
| QUIC | `localhost:63004` |
| Unix socket | `/var/run/qrdbd/qrdbd.sock` |
| MCP | `https://localhost:63005/mcp` |

The profile also names a CA file, a client certificate file and its key file.

## Embedded server profile

`EmbeddedSetupWizard.svelte` saves an embedded profile with the data directory
(`~/.config/qrdb/servers/<name>` by default), whether Raft is on, the discovery
method (`multicast`, `dns` or `static` peers) and the barrier mode. It then
connects, which starts the server, and calls `ceremony.initialize` once.
