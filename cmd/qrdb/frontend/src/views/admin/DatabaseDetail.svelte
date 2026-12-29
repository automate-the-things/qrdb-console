<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  One database's page (?sheet=database-<name>): its facts, the holders of a
  Shamir barrier, the settings, the SQL wire protocols, the replication
  factor of a dedicated-raft database and the drop. Creating a database is
  the database wizard's alone.
-->
<script lang="ts">
  import type { Client, DatabaseInfo, DatabaseProtocolConfig } from "@qrdb/sdk";
  import { ChevronLeft, RefreshCw, Trash2 } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { Button, ConfirmDialog, Field, Skeleton, StatusDot, TextInput, Toggle } from "../../components/ui/index.ts";
  import type { Tone } from "../../components/ui/index.ts";
  import { showToast } from "$stores/toast.svelte.ts";
  import { connManagerStore } from "$stores/connection-manager.svelte.ts";
  import { databaseStore, removeDatabase, updateDatabase } from "$stores/database.svelte.ts";
  import { fetchSqlCapabilities, protocolAbsence, SQL_UNREPORTED } from "../../lib/sqlCapabilities.ts";
  import DatabaseHoldersPanel from "../../components/DatabaseHoldersPanel.svelte";
  import DatabaseSettingsForms from "../../components/database/DatabaseSettingsForms.svelte";
  import DatabaseEtcdSettings from "../../components/database/DatabaseEtcdSettings.svelte";
  import DatabaseSealControls from "../../components/database/DatabaseSealControls.svelte";

  let {
    client,
    databaseName,
    onBack,
    onDropped,
  }: { client: Client; databaseName: string; onBack: () => void; onDropped: (name: string) => void } = $props();

  const STATUS_TONES: Record<string, Tone> = { open: "ok", closed: "warn", error: "danger" };

  let loading = $state(true);
  let loadFailed = $state(false);
  let db: DatabaseInfo | null = $state(null);
  let confirmDrop = $state(false);
  let dropping = $state(false);
  let sqlUpdating = $state(false);
  let sqlCaps = $state.raw(SQL_UNREPORTED);
  let targetReplicas = $state("1");
  let scaling = $state(false);
  const targetValid = $derived(Number.isInteger(Number(targetReplicas)) && Number(targetReplicas) >= 1);

  const errMessage = (err: unknown, fallback: string): string => (err instanceof Error ? err.message : fallback);

  /**
   * Whether the shared list is still the one of the server a request went to:
   * another server can have a database of the same name.
   */
  const listBelongsTo = (profileId: string): boolean => databaseStore.profileId === profileId;

  // The server this page shows: a switch to another one mounts a new page.
  const pageProfileId = connManagerStore.activeProfileId;

  async function load(): Promise<void> {
    loading = true;
    try {
      db = await client.database.get(databaseName);
      if (db.replicas) targetReplicas = String(db.replicas);
      loadFailed = false;
    } catch (err: unknown) {
      loadFailed = true;
      showToast("error", errMessage(err, "Failed to load database"));
    } finally {
      loading = false;
    }
  }

  /**
   * Re-reads the database after a seal or unseal attempt, without the
   * skeleton, so the Database info status agrees with the seal section. The
   * attempt can be answered after another server was chosen: this page is gone
   * then, and the client would read the other server's database.
   */
  async function refresh(): Promise<void> {
    if (connManagerStore.activeProfileId !== pageProfileId) return;
    try {
      const next = await client.database.get(databaseName);
      db = next;
      if (listBelongsTo(pageProfileId)) updateDatabase(next);
    } catch (err: unknown) {
      showToast("error", errMessage(err, "Failed to reload database"));
    }
  }

  async function drop(): Promise<void> {
    if (dropping) return;
    dropping = true;
    // The page can be left, and another server chosen, before the answer.
    const name = databaseName;
    const profileId = connManagerStore.activeProfileId;
    try {
      await client.database.drop(name);
      if (listBelongsTo(profileId)) removeDatabase(name);
      showToast("success", `Database "${name}" dropped`);
      confirmDrop = false;
      if (connManagerStore.activeProfileId === profileId) onDropped(name);
    } catch (err: unknown) {
      showToast("error", errMessage(err, "Failed to drop database"));
    } finally {
      dropping = false;
    }
  }

  async function setProtocol(protocol: "mysql" | "postgresql", enabled: boolean): Promise<void> {
    if (db === null) return;
    const updated: DatabaseProtocolConfig = {
      mysql: protocol === "mysql" ? enabled : (db.protocol?.mysql ?? false),
      postgresql: protocol === "postgresql" ? enabled : (db.protocol?.postgresql ?? false),
    };
    sqlUpdating = true;
    const profileId = connManagerStore.activeProfileId;
    try {
      const next = await client.database.updateProtocol(db.name, updated);
      db = next;
      if (listBelongsTo(profileId)) updateDatabase(next);
      showToast("success", `${protocol === "mysql" ? "MySQL" : "PostgreSQL"} ${enabled ? "enabled" : "disabled"}`);
    } catch (err: unknown) {
      showToast("error", errMessage(err, "Failed to update SQL config"));
    } finally {
      sqlUpdating = false;
    }
  }

  async function scale(): Promise<void> {
    const n = Number(targetReplicas);
    if (db === null || !Number.isInteger(n) || n < 1) {
      showToast("warning", "Target replicas must be a whole number of at least 1.");
      return;
    }
    scaling = true;
    const profileId = connManagerStore.activeProfileId;
    try {
      const next = await client.database.scale(db.name, n);
      db = next;
      if (listBelongsTo(profileId)) updateDatabase(next);
      showToast("success", `Database "${next.name}" scaled to ${String(n)} replicas`);
    } catch (err: unknown) {
      showToast("error", errMessage(err, "Failed to scale database"));
    } finally {
      scaling = false;
    }
  }

  onMount(() => {
    void load();
    void fetchSqlCapabilities(client).then((caps) => {
      sqlCaps = caps;
    });
  });
</script>

<div class="flex flex-col gap-6" data-testid="database-detail">
  <header class="flex flex-wrap items-start justify-between gap-4">
    <div>
      <Button variant="ghost" size="sm" icon={ChevronLeft} onclick={onBack}>Databases</Button>
      <h1 class="mt-2 font-mono text-2xl font-semibold text-bone">{databaseName}</h1>
      <p class="mt-1 text-sm text-lichen">The database's settings, protocols and replication.</p>
    </div>
    {#if db !== null}
      <Button variant="danger" icon={Trash2} onclick={() => (confirmDrop = true)} data-testid="database-drop">Drop database</Button>
    {/if}
  </header>

  {#if db === null && loadFailed}
    <div
      class="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-pewter bg-felt p-4 text-sm text-bone"
      data-testid="database-detail-error"
    >
      <p>This database could not be loaded.</p>
      <Button icon={RefreshCw} busy={loading} onclick={() => void load()}>Retry</Button>
    </div>
  {:else if db === null}
    <Skeleton lines={4} label="Loading the database" />
  {:else}
    <section class="rounded-lg border border-pewter bg-felt p-4" aria-labelledby="db-info-h" data-testid="database-info">
      <h2 id="db-info-h" class="text-sm font-semibold text-bone">Database info</h2>
      <dl class="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-3">
        <div>
          <dt class="text-xs text-lichen">Name</dt>
          <dd class="font-mono text-bone">{db.name}</dd>
        </div>
        <div>
          <dt class="text-xs text-lichen">Backend</dt>
          <dd class="text-bone">{db.backend}</dd>
        </div>
        <div>
          <dt class="text-xs text-lichen">Status</dt>
          <dd data-testid="db-info-status"><StatusDot tone={STATUS_TONES[db.status] ?? "info"} label={db.status} /></dd>
        </div>
        {#if db.dataDir}
          <div>
            <dt class="text-xs text-lichen">Data directory</dt>
            <dd class="font-mono text-xs break-all text-bone">{db.dataDir}</dd>
          </div>
        {/if}
        {#if db.shardId !== undefined}
          <div>
            <dt class="text-xs text-lichen">Shard ID</dt>
            <dd class="font-mono text-bone">{db.shardId}</dd>
          </div>
        {/if}
        <div>
          <dt class="text-xs text-lichen">SQL protocols</dt>
          <dd class="text-bone" data-testid="database-protocols">
            MySQL {db.protocol?.mysql ? "on" : "off"}, PostgreSQL {db.protocol?.postgresql ? "on" : "off"}
          </dd>
        </div>
      </dl>
    </section>

    {#if db.barrier?.enabled}
      <DatabaseSealControls {client} database={db.name} mode={db.barrier.mode ?? ""} onchange={refresh} />
    {/if}

    {#if db.barrier?.enabled && db.barrier.mode === "shamir"}
      <DatabaseHoldersPanel {client} database={db.name} sharesTotal={db.barrier.sharesTotal ?? 0} sharesRequired={db.barrier.sharesRequired ?? 0} />
    {/if}

    <DatabaseSettingsForms
      {client}
      database={db}
      sections={["sql", "compaction", "raft", "barrier", "connection"]}
      onUpdated={(next) => {
        db = next;
        updateDatabase(next);
      }}
    />

    <section class="flex flex-col gap-3 rounded-lg border border-pewter bg-felt p-4" aria-labelledby="db-sql-h" data-testid="database-sql-protocols">
      <h2 id="db-sql-h" class="text-sm font-semibold text-bone">SQL wire protocols</h2>
      <p class="text-sm text-lichen">Serve this database over the MySQL or PostgreSQL wire protocol.</p>
      <!-- Bound to the stored setting: a refused change leaves the switch where it was. -->
      <Toggle
        label="MySQL"
        hint={protocolAbsence(sqlCaps, "mysql")}
        bind:checked={() => db?.protocol?.mysql ?? false, (on) => void setProtocol("mysql", on)}
        disabled={sqlUpdating || (sqlCaps.mysql === false && !db.protocol?.mysql)}
        data-testid="database-sql-mysql"
      />
      <Toggle
        label="PostgreSQL"
        hint={protocolAbsence(sqlCaps, "postgresql")}
        bind:checked={() => db?.protocol?.postgresql ?? false, (on) => void setProtocol("postgresql", on)}
        disabled={sqlUpdating || (sqlCaps.postgresql === false && !db.protocol?.postgresql)}
        data-testid="database-sql-postgresql"
      />
    </section>

    <DatabaseEtcdSettings
      {client}
      database={db}
      onUpdated={(next) => {
        db = next;
        if (listBelongsTo(pageProfileId)) updateDatabase(next);
      }}
    />

    {#if db.replicas}
      <section class="flex flex-col gap-3 rounded-lg border border-pewter bg-felt p-4" aria-labelledby="db-repl-h" data-testid="database-replication">
        <h2 id="db-repl-h" class="text-sm font-semibold text-bone">Replication</h2>
        <p class="text-sm text-lichen">
          Change the replication factor of this dedicated-raft database. Current replication factor:
          <span class="font-mono text-bone">{db.replicas}</span>.
        </p>
        <form
          class="flex items-end gap-3"
          onsubmit={(e) => {
            e.preventDefault();
            void scale();
          }}
        >
          <div class="w-40">
            <Field label="Target replicas" id="db-target-replicas">
              {#snippet control(a)}<TextInput {...a} type="number" min="1" mono bind:value={targetReplicas} disabled={scaling} />{/snippet}
            </Field>
          </div>
          <Button variant="primary" type="submit" busy={scaling} disabled={!targetValid}>Scale replicas</Button>
        </form>
      </section>
    {/if}
  {/if}
</div>

<ConfirmDialog
  open={confirmDrop}
  title="Drop database"
  message={`Drop database "${databaseName}" and all its data? This cannot be undone.`}
  confirmLabel="Drop database"
  danger
  onconfirm={() => void drop()}
  oncancel={() => (confirmDrop = false)}
  data-testid="database-drop-confirm"
/>
