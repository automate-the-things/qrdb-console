# Web UI use of the server API

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-27
> Conflicts with this document are defects. Fix them here first.

The console reaches the server only through the `Client` of `@qrdb/sdk`. This
document says which operations each screen calls and which tests cover the
area. The operations themselves are specified in
[go-qrdb](https://github.com/automate-the-things/go-qrdb).

Paths are relative to `cmd/qrdb/frontend/src/`, and specs to
`cmd/qrdb/frontend/e2e/`. A spec without a directory runs in the mocked tier.
The tiers are described in [engineering.md](engineering.md#tests).

## Cluster and health: `admin`

| Operations | Screen | Specs |
|---|---|---|
| `health`, `status`, `capabilities`, `peers`, `listJoinRequests` | `views/home/`; `status` also in `components/connections/EmbeddedSetupWizard.svelte` | `admin-dashboard`, `dom/dashboard-displays-roundtrip` |
| `peers`, `addMember`, `addObserver`, `promoteMember`, `removeMember`, `transferLeadership`, `drain`, `requestSnapshot` | `views/cluster/MembersSection.svelte` | `admin-cluster`, `dom/cluster-topology` |
| `mintJoinToken`, `joinTokenMintable`, `listJoinRequests`, `approveJoinRequest`, `rejectJoinRequest`, `retireJoinIdentity` | `views/cluster/JoinSection.svelte` | `admin-cluster`, `admin-cluster-web`, `web-mode-cluster`, `dom/join-token-roundtrip` |
| `nodeCompaction`, `setNodeCompaction` | `views/cluster/NodeCompactionSection.svelte` | `admin-cluster`, `dom/node-compaction-roundtrip` |
| `getTopology`, `startShard`, `stopShard`, `stateHashes` | `views/cluster/TopologyPage.svelte` | `admin-topology`, `admin-cluster-web`, `dom/cluster-topology` |
| `metrics` | `views/ops/MetricsPage.svelte` | `admin-metrics`, `dom/metrics-roundtrip`, `desktop/metrics` |

`rebalance` (`getImbalanceReport`, `getShardStats`, `createPlan`, `execute`) is
used by `views/cluster/RebalancePage.svelte`. Specs: `rebalance-panel`,
`rebalance-panel-web`, `dom/rebalance-roundtrip`, `real-backend/rebalance-real`.

Home also calls `seal.status`, `users.list` and `backups.list` for the seal state
and the "Needs your action" list.

No browser spec rejects a join request (`rejectJoinRequest`) or checks the join
requests listed on Home.

On connect, `stores/connection-manager.svelte.ts` calls `getTopology` and the
read operation of most admin views. A view the server refuses is hidden. Auth
Factors, Authorize, Metrics, Settings and Daemon are not checked. Spec:
`dom/tenant-user-access`.

## Databases: `database`, `volumePools`

| Operations | Screen | Specs |
|---|---|---|
| `database.list` | `views/admin/DatabaseManager.svelte`, `views/MainApp.svelte` (for the rail), `views/admin/UserDetail.svelte`, `views/admin/RoleDetail.svelte` | `admin-databases`, `dom/database-manager-roundtrip` |
| `database.create` | `components/wizard/database/StepDatabaseCreating.svelte` | `database-wizard-*`, `dom/database-wizard-roundtrip`, `real-backend/database-wizard-real` |
| `database.get`, `scale`, `drop`, `updateProtocol` | `views/admin/DatabaseDetail.svelte`; `updateProtocol` also in `views/user/DatabaseSettingsView.svelte` | `admin-databases`, `database-scale`, `dom/database-manager-roundtrip` |
| `database.updateSQL`, `updateEtcd`, `updateRaft`, `updateCompaction`, `updateConnection` | the settings sections in `components/database/` | `database-settings`, `database-etcd`, `dom/database-settings-roundtrip`, `real-backend/database-etcd-real` |
| `database.barrierStatus`, `seal`, `unseal` | `components/database/DatabaseSealControls.svelte`; `barrierStatus` also in `components/DatabaseHoldersPanel.svelte` | `database-seal`, `web-mode-database-seal`, `database-etcd-seal` |
| `volumePools.list`, `get`, `create`, `update`, `delete`, `listTenants` | `views/admin/VolumePoolManager.svelte`; `list` also in `views/admin/tenants/TenantCreateSheet.svelte` | `admin-volume-pools`, `dom/audit-volume-pools` |

### etcd listener

The create request carries etcd as `protocol.etcd`; `updateEtcd` sends the same
fields on their own. The listener is offered only on a Raft server, for a
database on the Raft backend, when `capabilities` reports `etcd`. In a browser,
the wizard also needs a cluster of more than one node. On the desktop, a Raft
profile is enough. If the capabilities cannot be read, the wizard and the
settings show the error and offer no control.

| Field | Request field | Rule |
|---|---|---|
| listen address | `listenAddr` | required when etcd is on |
| advertised client URLs | `advertiseClientUrls` | optional, separated by commas |

The settings show `etcd: configured` or `etcd: off`. "Configured" means the
setting is recorded; no operation reports whether the listener is serving.
When it cannot be changed, the settings give the reason.

### Barrier

The server fixes a database's encryption barrier at creation, so the settings
show it read-only. The M-of-N of a Shamir barrier can change, through a rekey
from the share holders panel.

## Data in a database

`DatabaseWorkspace.svelte` narrows the client with `databaseScoped`, so the
tools work on the open database. Collections, SQL browser and Settings get the
client as it is and name the database in each call. The Indexes tab in
Collections is the exception: its calls name no database, so
`CollectionView.svelte` gives it a client narrowed with `databaseScoped`.

| Service: operations | Screen in `views/user/` | Specs |
|---|---|---|
| `kv`: `scan`, `list`, `get`, `put`, `putIfAbsent`, `compareAndSwap`, `delete` | `KVExplorer.svelte` | `kv-crud`, `kv-consistency-guarded`, `dom/kv-explorer-roundtrip`, `real-backend/kv-crud-real` |
| `mvcc`: `range`, `currentRevision`, `getRevision`, `getAtRevision`, `putWithLease`, `compact`, `restoreToRevision` | `KVExplorer.svelte`, `components/kv/` | `kv-mvcc`, `kv-explorer-restore`, `dom/kv-mvcc-advanced-roundtrip`, `dom/mvcc-compact-roundtrip` |
| `collection`: `list`, `get`, `create`, `drop`, `listDocuments`, `getDocument`, `insertDocument`, `updateDocument`, `deleteDocument` | `CollectionView.svelte`, `components/collection/` | `collection`, `collections-crud`, `dom/collections-roundtrip` |
| `index`: `list`, `create`, `drop`, `query`, `scan` | `IndexManager.svelte`, `CollectionView.svelte` | `index`, `index-operations`, `dom/indexes-roundtrip`, `real-backend/index-query-real` |
| `transaction`: `execute` | `TransactionView.svelte` | `transaction`, `dom/transactions-batch-roundtrip`, `real-backend/transaction-real` |
| `batch`: `execute`, `importFile`, `importContent`, `availableImportFormats`, `availableCodecs` | `BatchView.svelte` | `batch`, `batch-import`, `dom/batch-roundtrip`, `real-backend/batch-real` |
| `watch`: `watch`, `watchPrefix` | `WatchView.svelte` | `watch`, `dom/watch-roundtrip`, `real-backend/watch-events-real` |
| `lease`: `list`, `grant`, `revoke`, `keepAlive`, `timeToLive` | `LeaseManager.svelte` | `lease`, `dom/leases-locks-roundtrip`, `real-backend/lease-real` |
| `lock`: `list`, `acquire`, `tryLock`, `extend`, `release`, `status` | `LockManager.svelte` | `lock`, `dom/leases-locks-roundtrip` |
| time series: `listMetrics`, `query`, `richQuery`, `aggregate`, `writePoint`, `writeBatch`, `deleteSeries`, `getRetention`, `setRetention` | `TimeSeriesView.svelte` | `timeseries`, `dom/timeseries-roundtrip`, `dom/timeseries-advanced-roundtrip` |
| `vector`: namespaces `listNamespaces`, `createNamespace`, `getNamespaceInfo`, `deleteNamespace`; vectors `listVectors`, `getVector`, `upsertVector`, `batchUpsert`, `updateMetadata`, `deleteVector`, `batchDeleteVectors`; search `searchSimilar`, `hybridSearch`, `searchByID`, `searchByMetadata`; index `getIndexStats`, `rebuildIndex`, `getRebuildProgress`, `compactNamespace`, `getCompactionProgress` | `VectorView.svelte` | `vector`, `vector-database`, `dom/vector-roundtrip`, `dom/vector-advanced-roundtrip` |
| `rag`: `ingestDocument`, `query`, `listDocuments`, `deleteDocument` | `RAGView.svelte` | `rag`, `web-mode-rag`, `real-backend/sdk-wire-rag-real` |
| `vlog`: `list`, `get`, `create`, `append`, `head`, `signHead`, `rotateKey`, `proveInclusion`, `proveConsistency`, `expireBodies` | `VlogView.svelte` | `vlog`, `dom/vlog-roundtrip` |
| `sql`: `query` | `SQLBrowserScoped.svelte` | `sql-browser`, `dom/sql-browser-roundtrip` |

- Read consistency is `strong`, `linearizable` or `eventual`. Follower reads
  are not offered.
- A browser cannot name a path on the server, so it imports with
  `importContent`. The desktop can import a path with `importFile`.
- The list of value codecs (`availableCodecs`) is desktop only. A browser does not
  ask for it: the Batch tab lists `json` alone and says that the server list is
  unavailable.
- `DatabaseWorkspace.svelte` hides the RAG tab when `admin.capabilities` reports
  `rag` as false. It hides the Verifiable Logs tab when `vlog.list` answers that
  the server has no such service. Specs: `rag`, `vlog`.

## Access

| Service: operations | Screen in `views/admin/` | Specs |
|---|---|---|
| `tenants`: `list`, `create`, `delete` | `TenantManager.svelte`, `tenants/TenantCreateSheet.svelte` | `tenant-crud`, `dom/tenant-management` |
| `tenants`: `get`, `update`, `updateQuotas`, `updateEntitlements`, `listTrustAnchors`, `addTrustAnchors`, `removeTrustAnchor` | `TenantDetail.svelte` | `tenant-metadata`, `tenant-quotas`, `tenant-trust-anchors`, `dom/tenant-management`, `dom/tenant-update-roundtrip` |
| `tenants`: `update` (status), `barrierSeal`, `listDeleted`, `reconcileDeleted` | `TenantLifecycleSection.svelte`, `DeletedTenantsSection.svelte` | `tenant-lifecycle`, `tenant-lifecycle-web` |
| `tenants`: `barrierInit`, `barrierStatus`, `barrierUnseal` | sheets in `tenants/`; `barrierStatus` also in `TenantLifecycleSection.svelte` | `tenant-barrier-form`, `tenant-barrier-unseal`, `dom/barrier-tenant-roundtrip` |
| `certs`: `listDelegationPolicies`, `putDelegationPolicy`, `deleteDelegationPolicy` | `TenantDetail.svelte` | `tenant-delegation-policies`, `dom/tenant-delegation-roundtrip` |
| `users`: `list`, `getUserByUsername`, `getUserByEmail`, `getUserByCertThumbprint` | `UserManager.svelte` | `admin-users`, `dom/users-lifecycle-lookup-roundtrip` |
| `users`: `get`, `create`, `update`, `delete`, `activatePending`, `enable`, `disable`, `suspend`, `unsuspend`, `addCertBinding`, `removeCertBinding` | `UserDetail.svelte` | `admin-users`, `dom/user-detail-roundtrip`, `dom/users-roles-roundtrip` |
| `invitations`: `invite`, `redeem` | `components/admin/InviteUserModal.svelte`, `components/RedeemInvitationModal.svelte` | `admin-invitations`, `web-mode-redeem-invitation`, `dom/invitation-redeem-roundtrip` |
| `roles`: `list`, `get`, `create`, `update`, `delete`, `listPermissions`, `assign`, `unassign`, `reconcileBuiltIn`, `reconcileBuiltInAllTenants` | `RoleManager.svelte`, `RoleDetail.svelte`, `UserDetail.svelte` | `admin-roles`, `admin-users`, `dom/roles-reconcile-roundtrip`, `real-backend/role-crud-real` |
| `roles`: `authorize` | `AuthorizeInspector.svelte` | `admin-authorize`, `dom/authorize-roundtrip` |
| `roles`: `listOwnPermissions` | `views/user/MyPermissions.svelte` | `my-permissions` |
| `groups`: `list`, `create`, `update`, `delete`, `members`, `addMember`, `removeMember` | `GroupsPage.svelte`, `GroupSheet.svelte`, `GroupMembers.svelte` | `admin-groups`, `dom/groups-roundtrip` |
| `abacPolicies`: `list`, `get`, `create`, `update`, `delete` | `PolicyManager.svelte` | `admin-policies` |
| `authFactors`: `list`, `add`, `relabel`, `rotate`, `remove` | `AuthFactorsPage.svelte` | `admin-auth-factors`, `dom/auth-factors-roundtrip` |
| `certs`: `list`, `issueCert`, `issueCertWithLocalKey`, `enrollCert`, `export`, `revoke` | `CertManager.svelte` | `admin-certs`, `dom/certs-roundtrip` |

Pages also call `tenants.list`, `users.list`, `roles.list` and `groups.list` to
fill their selection lists, so these run outside the screens above too.

Delegation policies are edited only on a page the server has proven to be the
caller's own tenant (`lib/ownTenant.ts`).

## Keys and seal

| Service: operations | Screen | Specs |
|---|---|---|
| `seal`: `status`, `initialize`, `initializeShamir`, `unseal`, `seal`, `clusterUnseal`, `changePassphrase`, `enableEncryption` | `views/admin/SealManager.svelte`, `App.svelte`; `status` also in `views/MainApp.svelte` | `admin-seal`, `unseal`, `dom/barrier-passphrase`, `dom/enable-encryption-roundtrip`, `dom/cluster-seal-roundtrip` |
| `seal`: `enableEncryption` for a tenant | `views/admin/tenants/TenantEnableEncryptionSheet.svelte` | `web-mode-tenant-enable-encryption` |
| `seal`: `generateRecoveryKeys`, `recoveryStatus`, `deleteRecoveryKeys` | `components/RecoveryKeyPanel.svelte` | `dom/barrier-shamir`, `real-backend/recovery-keys` |
| `officers`: `listOfficers`, `registerOfficer`, `registerRecoveryOfficer`, `revokeOfficer`, `startRekey` | `views/admin/SealManager.svelte`; `listOfficers` also in `components/ServerInitWizard.svelte` | `admin-seal-officers`, `admin-seal-recovery-officers`, `real-backend/shamir-rekey` |
| `officers`: `listTenantOfficers`, `registerTenantOfficer`, `revokeTenantOfficer`, `startTenantRekey` | `views/admin/tenants/TenantHoldersSheet.svelte`; `listTenantOfficers` also in `views/admin/tenants/TenantBarrierInitSheet.svelte` | `tenant-holders` |
| `officers`: `initializeDatabaseShamir`, `listDatabaseOfficers`, `registerDatabaseOfficer`, `revokeDatabaseOfficer`, `unenrolDatabaseOfficer`, `startDatabaseRekey` | `components/DatabaseHoldersPanel.svelte`; the first and third also in `components/wizard/database/StepDatabaseHolders.svelte` | `database-holders`, `dom/database-holders-roundtrip` |
| `ceremony`: `initialize`, `status`, `signCSR` | `components/ServerInitWizard.svelte`, `components/connections/EmbeddedSetupWizard.svelte`, `views/admin/SealManager.svelte` | `ceremony-init-wizard`, `web-mode-server-init-wizard`, `dom/ceremony-passphrase-roundtrip` |
| `credentials`: `list`, `store`, `retrieve`, `rotate`, `delete`, `listVersions`, `retrieveVersion`, `gcExpired`, `strategy`, `submit` | `views/admin/CredentialManager.svelte` | `credential-manager`, `credential-manager-web`, `dom/credentials-roundtrip` |
| `dek`: `status`, `rotate`, `retire`, `rewrap` | `views/keys/TenantKeysPage.svelte` | `tenant-keys-visibility`, `tenant-keys-refresh`, `dom/tenant-keys-roundtrip` |

## Operations

| Service: operations | Screen in `views/ops/` | Specs |
|---|---|---|
| `backups`: `list`, `get`, `create`, `restore`, `verify`, `delete` | `BackupsPage.svelte` | `backup-manager`, `dom/backup-restore-roundtrip`, `real-backend/backup-real` |
| `audit`: `query`, `verifyChain`, `verifyReplicatedChain` | `AuditPage.svelte` | `admin-audit`, `audit-verify-web`, `audit-verify-desktop`, `dom/audit-log-roundtrip` |
| `embedding`: `listModels`, `embed`, `batchEmbed` | `EmbeddingsPage.svelte` | `embeddings`, `web-mode-embeddings`, `real-backend/embeddings-real` |
| `config`: `initialized`, `isEmbeddedAvailable` | `SettingsPage.svelte` | `admin-settings`, `admin-settings-connection`, `dom/settings-roundtrip` |
| `connection`: `isConnected`, `getVersion`, `disconnect` | `SettingsPage.svelte`; `getVersion` also in `views/MainApp.svelte` | `admin-settings`, `admin-settings-connection`, `dom/settings-roundtrip` |

In a browser, `App.svelte` and `stores/connection-manager.svelte.ts` open the
connection with `connection.connect`.

## Desktop only

These services have no server route behind them. They control the desktop
application itself.

| Service: operations | Screen | Specs |
|---|---|---|
| `connectionManager`: `listProfiles`, `saveProfile`, `deleteProfile`, `connect`, `disconnect`, `getState`, `setActive`, `getActiveProfileId`, `isEmbeddedAvailable` | `stores/connection-manager.svelte.ts`; `saveProfile` also in `components/connections/EmbeddedSetupWizard.svelte` | `embedded-server`, `wails-bindings-smoke` |
| `embeddedServer`: `savedConfig`, `hasSavedConfig`, `clearSavedConfig` | `components/EmbeddedServerPanel.svelte` | `embedded-server` |
| `daemon`: `daemonStatus`, `daemonLogs`, `startDaemon`, `stopDaemon`, `restartDaemon` | `components/admin/DaemonPanel.svelte` | `admin-daemon` |

## Not available

| Feature | State |
|---|---|
| SQL privileges (GRANT and REVOKE per table) | no screen |
| GPU state of a vector index | no screen |
| Invitation list and reissue | no screen; the console only creates and redeems invitations |
| Root tokens | no screen |
| Credentials near expiry on Home | not listed; the Certificates page marks a certificate that expires within 30 days |
| Join tokens over a local connection | the Cluster page asks for a connection to a cluster node (`joinTokenMintable`) |
| Join requests over a connection that cannot review them | the Cluster page asks for a REST connection to the node |
| `authFactors.get` | not called; the factor sheet opens from the listed record |
| Changing a database's barrier | not possible after creation, except a rekey of a Shamir barrier's shares |

## Shell

These surfaces call no operation of their own.

| Surface | Source | Specs |
|---|---|---|
| Router | `lib/router/` | `shell` |
| Rail and drawer | `components/shell/Rail.svelte`, `RailServer.svelte`, `nav.ts` | `shell`, `admin-sidebar-complete-nav`, `dom/tenant-user-access` |
| Scope switcher | `components/shell/ScopeSwitcher.svelte` | `shell`, `admin-dashboard` |
| Command palette | `components/shell/CommandPalette.svelte` | `shell` |
