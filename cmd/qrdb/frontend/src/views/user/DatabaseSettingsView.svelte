<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  Database settings, user scope: the database's details, its SQL wire
  protocols and the settings the user role may change (SQL concurrency and
  scheduled compaction). The workspace owns the database; a save updates
  the shared store so the workspace tabs follow at once.
-->
<script lang="ts">
  import type { Client, DatabaseInfo, DatabaseProtocolConfig } from "@qrdb/sdk";
  import { StatusDot, Toggle } from "../../components/ui/index.ts";
  import type { Tone } from "../../components/ui/index.ts";
  import { showToast } from "../../stores/toast.svelte.ts";
  import { connManagerStore } from "../../stores/connection-manager.svelte.ts";
  import { listBelongsTo, updateDatabase } from "../../stores/database.svelte.ts";
  import { fetchSqlCapabilities, protocolAbsence, SQL_UNREPORTED } from "../../lib/sqlCapabilities.ts";
  import type { SqlProtocol } from "../../lib/sqlCapabilities.ts";
  import DatabaseSettingsForms from "../../components/database/DatabaseSettingsForms.svelte";
  import type { SettingsSection } from "../../components/database/DatabaseSettingsForms.svelte";

  /** Settings forms the user role may change on its own database. */
  const USER_SECTIONS: readonly SettingsSection[] = ["sql", "compaction"];

  let { client, database: initialDatabase }: { client: Client; database: DatabaseInfo } = $props();

  // The server this view shows: a switch to another one mounts a new view.
  const pageProfileId = connManagerStore.activeProfileId;

  // Follows the prop (another database selected) and takes the fresh
  // snapshot after a save.
  let database = $derived(initialDatabase);
  let sqlUpdating = $state(false);

  let sqlCaps = $state.raw(SQL_UNREPORTED);
  $effect(() => {
    let current = true;
    sqlCaps = SQL_UNREPORTED;
    void fetchSqlCapabilities(client).then((caps) => {
      if (current) sqlCaps = caps;
    });
    return () => {
      current = false;
    };
  });

  const STATUS_TONES: Record<string, Tone> = { open: "ok", closed: "warn", error: "danger" };

  function protocolName(p: SqlProtocol): string {
    return p === "mysql" ? "MySQL" : "PostgreSQL";
  }

  function saved(db: DatabaseInfo): void {
    database = db;
    // The workspace tab bar derives the SQL browser tab from the store. A late
    // answer must not reach the list of a server chosen since.
    if (listBelongsTo(pageProfileId)) updateDatabase(db);
  }

  async function toggleSQL(protocol: SqlProtocol, enabled: boolean): Promise<void> {
    const updated: DatabaseProtocolConfig = {
      mysql: protocol === "mysql" ? enabled : (database.protocol?.mysql ?? false),
      postgresql: protocol === "postgresql" ? enabled : (database.protocol?.postgresql ?? false),
    };
    sqlUpdating = true;
    try {
      saved(await client.database.updateProtocol(database.name, updated));
      showToast("success", `${protocolName(protocol)} ${enabled ? "enabled" : "disabled"}`);
    } catch (err: unknown) {
      showToast("error", err instanceof Error ? err.message : "Failed to update SQL configuration");
    } finally {
      sqlUpdating = false;
    }
  }
</script>

<div class="flex flex-col gap-6">
  <section class="rounded-lg border border-pewter bg-felt p-4" aria-labelledby="db-info-h" data-testid="db-info">
    <h2 id="db-info-h" class="text-base font-semibold text-bone">Database details</h2>
    <dl class="mt-3 grid grid-cols-2 gap-x-6 gap-y-4 text-sm md:grid-cols-3">
      <div>
        <dt class="text-xs text-lichen">Name</dt>
        <dd class="font-mono text-bone" data-testid="db-info-name">{database.name}</dd>
      </div>
      <div>
        <dt class="text-xs text-lichen">Backend</dt>
        <dd class="text-bone" data-testid="db-info-backend">{database.backend}</dd>
      </div>
      <div>
        <dt class="text-xs text-lichen">Status</dt>
        <dd>
          <StatusDot
            tone={STATUS_TONES[database.status] ?? "info"}
            label={database.status}
            pulse={database.status === "open"}
          />
        </dd>
      </div>
      {#if database.dataDir}
        <div class="col-span-2">
          <dt class="text-xs text-lichen">Data directory</dt>
          <dd class="break-all font-mono text-xs text-bone">{database.dataDir}</dd>
        </div>
      {/if}
      {#if database.shardId !== undefined}
        <div>
          <dt class="text-xs text-lichen">Shard</dt>
          <dd class="font-mono text-bone tabular-nums">{database.shardId}</dd>
        </div>
      {/if}
    </dl>
  </section>

  <section class="rounded-lg border border-pewter bg-felt p-4" aria-labelledby="db-proto-h" data-testid="db-protocols">
    <h2 id="db-proto-h" class="text-base font-semibold text-bone">SQL wire protocols</h2>
    <p class="mt-1 text-sm text-lichen">Serve this database over a SQL wire protocol. Changes apply at once, without a restart.</p>
    <!-- Bound to the stored setting: a refused change leaves the switch where it was. -->
    <div class="mt-3 flex flex-col gap-3">
      <Toggle
        label="MySQL"
        hint={protocolAbsence(sqlCaps, "mysql") || "MySQL wire protocol, port 3306"}
        bind:checked={() => database.protocol?.mysql ?? false, (on) => void toggleSQL("mysql", on)}
        disabled={sqlUpdating || (sqlCaps.mysql === false && !database.protocol?.mysql)}
        data-testid="db-protocol-mysql"
      />
      <Toggle
        label="PostgreSQL"
        hint={protocolAbsence(sqlCaps, "postgresql") || "PostgreSQL wire protocol, port 5432"}
        bind:checked={() => database.protocol?.postgresql ?? false, (on) => void toggleSQL("postgresql", on)}
        disabled={sqlUpdating || (sqlCaps.postgresql === false && !database.protocol?.postgresql)}
        data-testid="db-protocol-postgresql"
      />
    </div>
  </section>

  <DatabaseSettingsForms {client} {database} sections={USER_SECTIONS} onUpdated={saved} />
</div>
