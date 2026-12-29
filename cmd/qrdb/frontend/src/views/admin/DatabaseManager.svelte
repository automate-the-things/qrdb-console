<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.
-->
<script lang="ts">
  import type { Client, DatabaseInfo } from "@qrdb/sdk";
  import { onMount } from "svelte";
  import { Database, Plus, RefreshCw } from "@lucide/svelte";
  import { Button, EmptyState, StatusDot, Table } from "../../components/ui/index.ts";
  import type { Column, Tone } from "../../components/ui/index.ts";
  import { closeSheet, openSheet, routerStore } from "../../lib/router/index.ts";
  import { showToast } from "$stores/toast.svelte.ts";
  import { connManagerStore } from "$stores/connection-manager.svelte.ts";
  import { navigateToCreateDatabase } from "$stores/navigation.svelte.ts";
  import DatabaseDetail from "./DatabaseDetail.svelte";

  let { client }: { client: Client } = $props();

  // Deep link: ?sheet=database-<name> opens one database's page. Create
  // opens the database wizard, the one way to create a database.
  const DATABASE_SHEET = "database-";

  const STATUS_TONES: Record<string, Tone> = { open: "ok", closed: "warn", error: "danger" };

  let databases: DatabaseInfo[] = $state([]);
  let loading = $state(true);
  /** True when the last list read failed: an unloaded list is not an empty one. */
  let loadFailed = $state(false);

  const detailName = $derived(
    routerStore.sheet.startsWith(DATABASE_SHEET) ? routerStore.sheet.slice(DATABASE_SHEET.length) : null,
  );

  const columns: Column<DatabaseInfo>[] = [
    { id: "name", label: "Name", sortable: true, mono: true, value: (d) => d.name },
    { id: "backend", label: "Backend", sortable: true, value: (d) => d.backend },
    { id: "status", label: "Status", sortable: true, value: (d) => d.status },
  ];

  /** Bumped on every list read: only the latest one's outcome is applied. */
  let listRead = 0;

  async function fetchDatabases(): Promise<void> {
    const read = ++listRead;
    loading = true;
    try {
      const list = await client.database.list();
      if (read !== listRead) return;
      databases = [...list];
      loadFailed = false;
    } catch (err: unknown) {
      if (read !== listRead) return;
      loadFailed = true;
      showToast("error", err instanceof Error ? err.message : "Failed to fetch databases");
    } finally {
      if (read === listRead) loading = false;
    }
  }

  function back(): void {
    closeSheet();
    void fetchDatabases();
  }

  /**
   * Leaves a dropped database's page, unless another page was opened before
   * the answer; its row goes even if the read fails.
   */
  function dropped(name: string): void {
    databases = databases.filter((d) => d.name !== name);
    if (detailName === name) closeSheet();
    void fetchDatabases();
  }

  onMount(() => {
    void fetchDatabases();
  });
</script>

{#if detailName !== null}
  <!-- Keyed by name: a hash move from one database's sheet to another's
       mounts a fresh detail, so its reads and saves target the new one. -->
  {#key detailName}
    <DatabaseDetail {client} databaseName={detailName} onBack={back} onDropped={dropped} />
  {/key}
{:else}
  <div class="flex flex-col gap-6">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold text-bone">Databases</h1>
        <p class="mt-1 text-sm text-lichen">Create, manage and monitor the databases on this server.</p>
      </div>
      <div class="flex items-center gap-3">
        <Button icon={RefreshCw} busy={loading} onclick={() => void fetchDatabases()}>Refresh</Button>
        <Button variant="primary" icon={Plus} onclick={() => navigateToCreateDatabase(connManagerStore.activeProfileId)}>Create database</Button>
      </div>
    </header>

    {#if loadFailed}
      <div
        class="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-pewter bg-felt p-4 text-sm text-bone"
        data-testid="database-list-error"
      >
        <p>The database list could not be loaded.</p>
        <Button icon={RefreshCw} busy={loading} onclick={() => void fetchDatabases()}>Retry</Button>
      </div>
    {/if}

    <Table
      caption="Databases"
      {columns}
      rows={databases}
      rowkey={(d) => d.name}
      pageSize={25}
      onrowclick={(d) => openSheet(`${DATABASE_SHEET}${d.name}`)}
      data-testid="database-table"
    >
      {#snippet cell(d, col)}
        {#if col.id === "status"}
          <StatusDot tone={STATUS_TONES[d.status] ?? "info"} label={d.status} />
        {:else if col.id === "name"}
          <span class="font-mono">{d.name}</span>
        {:else}
          {d.backend}
        {/if}
      {/snippet}
      {#snippet empty()}
        {#if !loading && !loadFailed}
          <EmptyState
            icon={Database}
            title="No databases"
            description="Create a database to store keys, documents, time series or vectors."
          />
        {/if}
      {/snippet}
    </Table>
  </div>
{/if}
