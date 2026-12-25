<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  DatabaseSettingsForms.svelte
  ============================
  A database's settings sections: SQL concurrency (database.updateSQL),
  scheduled compaction (database.updateCompaction), Raft consensus
  (database.updateRaft), the encryption barrier (read-only: fixed at
  creation) and the remote connection (database.updateConnection). Each
  section validates its input, saves through the SDK call of the same name
  and shows the outcome inline. `sections` picks which render: the admin
  detail page shows all five, the user settings view the database tuning.
-->
<script lang="ts" module>
  export type SettingsSection = "sql" | "compaction" | "raft" | "barrier" | "connection";
</script>

<script lang="ts">
  import type { Client, DatabaseInfo } from "@qrdb/sdk";
  import DatabaseBarrierSettings from "./DatabaseBarrierSettings.svelte";
  import DatabaseCompactionSettings from "./DatabaseCompactionSettings.svelte";
  import DatabaseConnectionSettings from "./DatabaseConnectionSettings.svelte";
  import DatabaseRaftSettings from "./DatabaseRaftSettings.svelte";
  import DatabaseSQLSettings from "./DatabaseSQLSettings.svelte";

  let {
    client,
    database,
    sections,
    onUpdated,
  }: {
    client: Client;
    database: DatabaseInfo;
    sections: readonly SettingsSection[];
    onUpdated: (db: DatabaseInfo) => void;
  } = $props();
</script>

{#if sections.includes("sql")}
  <DatabaseSQLSettings {client} {database} {onUpdated} />
{/if}
{#if sections.includes("compaction")}
  <DatabaseCompactionSettings {client} {database} {onUpdated} />
{/if}
{#if sections.includes("raft")}
  <DatabaseRaftSettings {client} {database} {onUpdated} />
{/if}
{#if sections.includes("barrier")}
  <DatabaseBarrierSettings {database} />
{/if}
{#if sections.includes("connection")}
  <DatabaseConnectionSettings {client} {database} {onUpdated} />
{/if}
