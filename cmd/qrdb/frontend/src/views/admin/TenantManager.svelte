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
  import type { Client, TenantInfo, ListTenantsResponse } from "@qrdb/sdk";
  import { TransportError } from "@qrdb/sdk";
  import type { Column, RowClickEvent } from "../../components/core/DataTable/types.ts";
  import { onMount } from "svelte";
  import { CrudTable } from "../../components/core/CrudTable";
  import { connectionMark } from "$stores/connection-manager.svelte.ts";
  import { showToast } from "$stores/toast.svelte.ts";
  import { sendOnConnection } from "../../lib/connection-batch.ts";
  import { errorText } from "./tenantDefault.ts";
  import PageHeader from "../../components/PageHeader.svelte";
  import TenantDetail from "./TenantDetail.svelte";
  import TenantLifecycleSection from "./TenantLifecycleSection.svelte";
  import DeletedTenantsSection from "./DeletedTenantsSection.svelte";
  import TenantCreateSheet from "./tenants/TenantCreateSheet.svelte";
  import TenantBarrierActions from "./tenants/TenantBarrierActions.svelte";
  import TenantBarrierInitSheet from "./tenants/TenantBarrierInitSheet.svelte";
  import TenantHoldersSheet from "./tenants/TenantHoldersSheet.svelte";
  import TenantUnsealSheet from "./tenants/TenantUnsealSheet.svelte";
  import TenantEnableEncryptionSheet from "./tenants/TenantEnableEncryptionSheet.svelte";
  import { CREATE_TENANT_SHEET, parseBarrierSheet } from "./tenants/tenant-sheets.ts";
  import { closeSheet, openSheet, routerStore } from "../../lib/router/index.ts";

  let { client }: { client: Client } = $props();

  /** The open sheet named by the URL's `?sheet=`, or "". */
  let sheet = $derived(routerStore.sheet ?? "");

  /** The per-tenant barrier sheet `?sheet=<kind>-<tenant id>` names, or null. */
  let barrierSheet = $derived(parseBarrierSheet(sheet));
  let barrierTenant = $derived(barrierSheet?.tenantId ?? "");

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  /** A listed tenant with the mark of the connection its list was asked for on. */
  type ListedTenant = TenantInfo & { readonly loadedOn: number };

  let tenants: ListedTenant[] = $state([]);
  let loading: boolean = $state(true);

  /** Controls visibility of the quota detail panel. */
  let showQuotaDetail: boolean = $state(false);

  /** The tenant ID whose quotas are being edited. */
  let quotaDetailTenantId: string = $state("");

  // ---------------------------------------------------------------------------
  // Columns
  // ---------------------------------------------------------------------------

  const columns: Column<ListedTenant>[] = [
    {
      id: "id",
      header: "ID",
      accessor: "id",
      sortable: true,
      width: "25%",
    },
    {
      id: "name",
      header: "Name",
      accessor: "name",
      sortable: true,
      filterable: true,
      filterType: "text",
    },
    {
      // Operator text: no render callback, which the DataTable would pass
      // to {@html}; the plain accessor value is escaped.
      id: "description",
      header: "Description",
      accessor: (row) => row.description ?? "",
      sortable: true,
      filterable: true,
      filterType: "text",
    },
    {
      id: "isolationType",
      header: "Isolation",
      accessor: (row: TenantInfo) => row.isolationType ?? "prefix",
      sortable: true,
      render: (value: unknown) => {
        switch (value) {
          case "barrier":
            return `<span class="badge badge-secondary badge-sm">barrier</span>`;
          case "volume":
            return `<span class="badge badge-accent badge-sm">volume</span>`;
          case "raft":
            return `<span class="badge badge-primary badge-sm">raft</span>`;
          default:
            return `<span class="badge badge-info badge-sm">prefix</span>`;
        }
      },
    },
    {
      id: "createdAt",
      header: "Created At",
      accessor: "createdAt",
      sortable: true,
    },
    {
      id: "updatedAt",
      header: "Updated At",
      accessor: "updatedAt",
      sortable: true,
    },
    {
      id: "quotas",
      header: "Quotas",
      accessor: (row: TenantInfo) => (row.quotas != null ? "Custom" : "Default"),
      sortable: false,
      render: (value: unknown) =>
        value === "Custom"
          ? `<span class="badge badge-accent badge-sm">Custom</span>`
          : `<span class="badge badge-ghost badge-sm">Default</span>`,
    },
  ];

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  /**
   * Why the server refused the tenant list, shown in place of the empty state:
   * "No tenants found." under a refusal would say the list is empty when the
   * server never gave it.
   */
  let listError = $state<string | null>(null);

  /** Fetches the tenant list from the server. */
  async function fetchTenants(): Promise<void> {
    const loadedOn = connectionMark();
    try {
      loading = true;
      const response: ListTenantsResponse = await client.tenants.list();
      tenants = (response.tenants ?? []).map((tenant) => ({ ...tenant, loadedOn }));
      listError = null;
    } catch (err: unknown) {
      if (err instanceof TransportError && (err.statusCode === 404 || err.statusCode === 501 || err.statusCode === 503)) {
        tenants = [];
        listError = null;
      } else {
        const msg = errorText(err, "Failed to fetch tenants");
        tenants = [];
        listError = msg;
        showToast("error", msg);
      }
    } finally {
      loading = false;
    }
  }

  /** Opens the create sheet; its URL is `#/access/tenants?sheet=create-tenant`. */
  function handleCreate(): void {
    openSheet(CREATE_TENANT_SHEET);
  }

  /** Deletes the tenants the user ticked. */
  async function handleDeleteSelected(selected: ListedTenant[]): Promise<void> {
    // Marks only grow: one row of an earlier connection stops the whole batch.
    const loadedOn = Math.min(...selected.map((tenant) => tenant.loadedOn));
    const answer = await sendOnConnection(selected, loadedOn, connectionMark, (tenant) =>
      client.tenants.delete(tenant.id),
    );
    const deletedCount = answer.done.length;
    const failed = answer.failed.map((tenant) => tenant.id);
    if (answer.notSent.length > 0) {
      const refused = failed.length > 0 ? `${failed.length} failed: ${failed.join(", ")}; ` : "";
      showToast(
        "warning",
        `Delete stopped because the connection changed: ${deletedCount} tenant${deletedCount !== 1 ? "s" : ""} deleted, ` +
          `${refused}${answer.notSent.length} not deleted. Open the page again to read the current list.`,
      );
    } else if (failed.length === 0) {
      showToast("success", `Deleted ${deletedCount} tenant${deletedCount !== 1 ? "s" : ""}.`);
    } else {
      const msg = `Deleted ${deletedCount} tenant${deletedCount !== 1 ? "s" : ""} (${failed.length} failed: ${failed.join(", ")}).`;
      showToast("error", msg);
    }
    // The lists of another server are not this batch's to read again.
    if (answer.connectionChanged) return;
    // A deleted tenant's id is now retired: re-read the deleted list too.
    if (deletedCount > 0) deletedListVersion++;
    await fetchTenants();
  }

  /** Bumped to re-mount the deleted-tenants section so it re-reads its list. */
  let deletedListVersion: number = $state(0);

  /** Opens the quota detail panel for a tenant row that was clicked. */
  function handleSelectRow(event: RowClickEvent<TenantInfo>): void {
    quotaDetailTenantId = event.row.id;
    showQuotaDetail = true;
  }

  /** Closes the quota detail panel and refreshes the tenant list. */
  function handleQuotaDetailBack(): void {
    showQuotaDetail = false;
    quotaDetailTenantId = "";
    void fetchTenants();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  onMount(() => {
    void fetchTenants();
  });
</script>

{#if showQuotaDetail}
  <TenantDetail {client} tenantId={quotaDetailTenantId} onBack={handleQuotaDetailBack} />

{:else}
  <!-- Tenant list -->
  <PageHeader title="Tenants" description="Manage tenant isolation, quotas, and encryption barriers" />
  <div class="flex flex-col gap-6">
    <CrudTable
      title="Tenants"
      data={tenants}
      {columns}
      {loading}
      pageSize={10}
      rowKey="id"
      showCreate={true}
      showDelete={true}
      createLabel="Create Tenant"
      deleteLabel="Delete Selected"
      emptyMessage={listError ?? "No tenants found."}
      oncreateclick={handleCreate}
      ondeleteselected={handleDeleteSelected}
      onrowclick={handleSelectRow}
    />

    <!-- Per-tenant barrier actions: each opens its sheet by URL. -->
    {#if tenants.length > 0}
      <TenantBarrierActions {tenants} />
    {/if}

    {#if tenants.length > 0}
      <TenantLifecycleSection {client} {tenants} onchanged={fetchTenants} />
    {/if}

    {#key deletedListVersion}
      <DeletedTenantsSection {client} />
    {/key}
  </div>
{/if}

<TenantCreateSheet
  {client}
  open={sheet === CREATE_TENANT_SHEET}
  onclose={closeSheet}
  oncreated={() => void fetchTenants()}
/>

<TenantBarrierInitSheet
  {client}
  open={barrierSheet?.kind === "barrier-init"}
  tenantId={barrierTenant}
  onclose={closeSheet}
  onchanged={() => void fetchTenants()}
/>

<TenantHoldersSheet
  {client}
  open={barrierSheet?.kind === "holders"}
  tenantId={barrierTenant}
  onclose={closeSheet}
/>

<TenantUnsealSheet
  {client}
  open={barrierSheet?.kind === "unseal"}
  tenantId={barrierTenant}
  onclose={closeSheet}
  onchanged={() => void fetchTenants()}
/>

<TenantEnableEncryptionSheet
  {client}
  open={barrierSheet?.kind === "enable-encryption"}
  tenantId={barrierTenant}
  onclose={closeSheet}
  onchanged={() => void fetchTenants()}
/>
