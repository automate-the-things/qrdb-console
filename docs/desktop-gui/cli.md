# Desktop GUI and the CLI

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-23
> Conflicts with this document are defects. Fix them here first.

The console defines no command. The `qrdb` binary is both the CLI and the
desktop application. It opens a window when it is built with desktop support
and these screens, and is started with no command, with no flags other than
`--log-level` and `--log-file`, and with a display. A desktop build without the
screens, started that way, exits with an error. In every other case the binary
is the CLI. The commands are documented in
[go-qrdb](https://github.com/automate-the-things/go-qrdb).

## Commands the screens name

Some work is done with a person's own key, so a screen shows a `qrdb` command
in place of a button. The screens name these commands. A change to one of them
in go-qrdb needs a change here.

| Command | Shown in `cmd/qrdb/frontend/src/` |
|---|---|
| `qrdb init` | `views/admin/SealManager.svelte` |
| `qrdb barrier init` | `views/MainApp.svelte`, when a connected server is not initialized |
| `qrdb barrier officer claim` | `components/ServerInitWizard.svelte`, `ApplyResult.svelte`, `RecoveryKeyPanel.svelte` (with `--domain recovery`) |
| `qrdb barrier quorum submit --op unseal` | `App.svelte`, `views/admin/SealManager.svelte` |
| `qrdb barrier quorum submit --op seal`, `--op rekey` | `views/admin/SealManager.svelte` |
| `quorum submit --domain recovery --op recover` (shown without `qrdb barrier`) | `RecoveryKeyPanel.svelte` |
| `qrdb enroll` | `components/admin/InviteUserModal.svelte` |
| `qrdb tenant barrier-officer claim` | `TenantBarrierInitSheet.svelte` |
| `qrdb tenant barrier-quorum submit --op unseal` | `TenantUnsealSheet.svelte` |
| `qrdb tenant barrier-quorum submit --op seal` | `TenantLifecycleSection.svelte` |
| `qrdb tenant barrier-quorum submit --op rekey` | `TenantHoldersSheet.svelte` |
| `qrdb database barrier-officer register`, `qrdb database barrier-init-shamir` | `StepDatabaseHolders.svelte` |
| `qrdb database barrier-officer claim` | `StepDatabaseHolders.svelte`, `DatabaseHoldersPanel.svelte` |
| `qrdb database barrier-quorum submit --op unseal` | `StepDatabaseHolders.svelte` |
| `qrdb database barrier-quorum submit --op rekey` | `DatabaseHoldersPanel.svelte` |

These commands exist in the source of go-qrdb v0.59.10-alpha.
