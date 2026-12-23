# Desktop GUI engineering

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-23
> Conflicts with this document are defects. Fix them here first.

What the front end does only on the desktop, and how that is tested. The stack,
stores, database wizard, build and all test tiers are in
[../gui/engineering.md](../gui/engineering.md). The Go side, its build tags and
its tests are in [go-qrdb](https://github.com/automate-the-things/go-qrdb).

Paths are relative to `cmd/qrdb/frontend/`.

## Invariants

- One code base runs in both places. A view calls the same `Client` services on
  the desktop and in a browser, and asks `isDesktop()` only where they differ.
- The front end calls the shell only through `@qrdb/sdk`.
- `EmbeddedSetupWizard` makes exactly one `ceremony.initialize` call, for every
  barrier mode including `none`. The call sets up the barrier and issues the
  first admin's certificate.
- Shamir holders are collected by `CeremonyOfficerForms` before the server is
  created. No call is made per holder.
- The first admin's credential (`StepAdminCredential`) is a certificate request,
  the admin's own certificate, or a generated key. The page never reads
  `adminKeyPem`. For a generated key it shows `adminKeyPath`, the file where
  the shell saved the key.
- The daemon page is offered only on the desktop and only for an external
  profile. An embedded server has no separate process to control.

## Embedded setup

After the summary, `EmbeddedSetupWizard` works through these phases and shows
each one:

1. save the profile;
2. connect, which starts the embedded server, and make the profile active;
3. initialize the barrier and issue the admin certificate;
4. check the server's health.

With go-qrdb v0.59.10-alpha phase 3 fails, because the wizard sends no SO PIN
and no user PIN. A retry starts again at phase 1 with a new profile ID; the
shell refuses it while the first profile, with the same data directory, is
saved.

The result panel (`ApplyResult.svelte`) shows the admin certificate, the
holders' certificates and the admin key path before the application opens the
server.

## Errors

| Condition | Behaviour |
|---|---|
| a phase of the embedded setup fails | the phase is marked failed and the server's or the shell's error is shown |
| the server is sealed | a notice points to the Seal Manager |
| the server is not initialized | a notice names the CLI command |
| the connection fails | a notice shows the error |

The three notices appear when the user connects from the rail or the scope
switcher. A connection made in **Add Server** shows no notice; the state, and
any error, is on the server's card there.

## Tests

The mocked tier runs desktop mode against a mock of the Wails bindings
(`e2e/fixtures/wails-mock.ts`). These specs cover what only the desktop has:

| Spec in `e2e/` | Covers |
|---|---|
| `admin-seal-officers` | embedded setup with a passphrase and with Shamir holders |
| `embedded-wizard-barrier-already-initialized` | embedded setup when the barrier is already initialized |
| `embedded-server` | the embedded server panel |
| `admin-daemon` | the daemon page |
| `wails-bindings-smoke` | the mocked bindings and their methods are present, and two `List` calls resolve |

The desktop tier (`playwright.desktop.config.ts`, specs in `e2e/desktop/`) runs
the real shell with `wails dev`. The dev server listens on `localhost:34115`;
`QRDB_DESKTOP_DEVSERVER` changes that. It needs the Go shell's sources, so it
does not run from this repository alone.
