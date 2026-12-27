# Desktop GUI use of the shell API

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-23
> Conflicts with this document are defects. Fix them here first.

On the desktop the console calls the same `Client` of `@qrdb/sdk` as in the
browser. `WailsClient` passes calls to the Go desktop shell over Wails IPC. It
answers the `connection` calls itself, and throws `NotImplementedError` for the
operations the shell does not have. The shell and its bindings are specified in
[go-qrdb](https://github.com/automate-the-things/go-qrdb). The operations each
screen uses are in [../gui/api.md](../gui/api.md).

There is no server API for the GUI. On an external server, a desktop user can do
what the certificate in the connection profile allows, and no more.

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
| `admin.listJoinRequests`, `approveJoinRequest`, `rejectJoinRequest`, `retireJoinIdentity` | calls the server | not available; the Cluster page asks for a REST connection to the node |
| `certs.issueCertWithLocalKey` | not offered; a CSR is required | the shell makes the key pair |
| `batch.availableCodecs` | not offered; the page lists `json` alone | lists the value codecs |
| `connection.getVersion` | the server's version | the word `embedded` in place of the version, for any profile |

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

The profile can also name a CA file, a client certificate file and its key file.

## Embedded server profile

`EmbeddedSetupWizard.svelte` saves an embedded profile with the data directory
(`~/.config/qrdb/servers/<slug>` by default, where the slug is made from the
server's name), whether Raft is on, the discovery method (`multicast`, `dns` or
`static` peers) and the barrier mode. It then connects, which starts the
server, and calls `ceremony.initialize` once.

The shell of go-qrdb v0.59.10-alpha differs from what the wizard expects:

- it does not expand `~`, so the default becomes a directory named `~` under the
  application's working directory;
- it ignores the discovery method and runs a single node;
- `ceremony.initialize` needs an SO PIN and a user PIN. The wizard sends
  neither, so the call is refused.
