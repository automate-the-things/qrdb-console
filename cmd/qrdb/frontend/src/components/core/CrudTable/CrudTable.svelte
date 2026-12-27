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
<script lang="ts" generics="T">
  import type { Snippet } from "svelte";
  import type {
    Column,
    RowClickEvent,
    SelectionChangeEvent,
  } from "../DataTable/types.ts";
  import DataTable from "../DataTable/DataTable.svelte";
  import FormModal from "../../FormModal.svelte";
  import ConfirmModal from "../../ConfirmModal.svelte";
  import { Plus, Trash2 } from "@lucide/svelte";

  let {
    title,
    data,
    columns,
    loading = false,
    pageSize = 10,
    pageSizeOptions = [10, 25, 50, 100],
    showCreate = true,
    showDelete = true,
    createLabel = "Create",
    deleteLabel = "Delete",
    oncreateclick,
    ondeleteselected,
    onrowclick,
    formModal,
    formModalTitle = "Create",
    formModalSubmitLabel = "Create",
    formModalLoading = false,
    onformsubmit,
    emptyMessage = "No data available",
    rowKey,
    compact = true,
    striped = true,
  }: {
    title: string;
    data: T[];
    columns: Column<T>[];
    loading?: boolean;
    pageSize?: number;
    pageSizeOptions?: number[];
    showCreate?: boolean;
    showDelete?: boolean;
    createLabel?: string;
    deleteLabel?: string;
    oncreateclick?: () => void;
    ondeleteselected?: (rows: T[]) => void;
    onrowclick?: (event: RowClickEvent<T>) => void;
    formModal?: Snippet;
    formModalTitle?: string;
    formModalSubmitLabel?: string;
    formModalLoading?: boolean;
    onformsubmit?: () => void;
    emptyMessage?: string;
    rowKey?: (keyof T | ((row: T) => string | number)) | undefined;
    compact?: boolean;
    striped?: boolean;
  } = $props();

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  let selectedRows: T[] = $state.raw([]);
  /** The rows the open confirmation names; a refresh under it does not change them. */
  let rowsToDelete: T[] = $state.raw([]);
  let showFormModal: boolean = $state(false);
  let showDeleteConfirm: boolean = $state(false);

  // ---------------------------------------------------------------------------
  // Derived
  // ---------------------------------------------------------------------------

  const selectedCount = $derived(selectedRows.length);
  const hasSelection = $derived(selectedCount > 0);

  /** The confirmation's question; it names the rows when `rowKey` can. */
  const deleteMessage = $derived.by(() => {
    const count = rowsToDelete.length;
    const names = rowKey === undefined ? "" : `: ${rowsToDelete.map(rowName).join(", ")}`;
    return `Are you sure you want to delete ${count} selected item${count !== 1 ? "s" : ""}${names}? This action cannot be undone.`;
  });

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  /** Names a row by its row key. */
  function rowName(row: T): string {
    if (rowKey === undefined) return "";
    return String(typeof rowKey === "function" ? rowKey(row) : row[rowKey]);
  }

  function handleSelectionChange(event: SelectionChangeEvent<T>): void {
    selectedRows = event.selectedData;
  }

  function handleCreateClick(): void {
    if (formModal !== undefined) {
      showFormModal = true;
    } else if (oncreateclick !== undefined) {
      oncreateclick();
    }
  }

  function handleDeleteClick(): void {
    if (!hasSelection) return;
    rowsToDelete = selectedRows;
    showDeleteConfirm = true;
  }

  function handleDeleteConfirm(): void {
    showDeleteConfirm = false;
    ondeleteselected?.(rowsToDelete);
  }

  function handleFormSubmit(): void {
    onformsubmit?.();
  }

  function handleFormCancel(): void {
    showFormModal = false;
  }

  /** Allows parent to programmatically close the form modal. */
  export function closeFormModal(): void {
    showFormModal = false;
  }

  /** Allows parent to programmatically open the form modal. */
  export function openFormModal(): void {
    showFormModal = true;
  }

  /** Allows parent to clear selection. */
  export function clearSelection(): void {
    selectedRows = [];
  }
</script>

<div class="flex flex-col">
  <!-- Toolbar -->
  <div class="flex items-center justify-between rounded-t-lg bg-base-200 px-4 py-3">
    <div class="flex items-center gap-2">
      <h3 class="text-sm font-semibold">{title}</h3>
      <span class="badge badge-sm badge-ghost">{data.length}</span>
    </div>
    <div class="flex items-center gap-2">
      {#if showDelete && ondeleteselected !== undefined}
        <button
          class="btn btn-error btn-sm"
          disabled={!hasSelection}
          onclick={handleDeleteClick}
        >
          <Trash2 class="h-4 w-4" />
          {deleteLabel}
          {#if hasSelection}
            <span class="badge badge-sm">{selectedCount}</span>
          {/if}
        </button>
      {/if}
      {#if showCreate}
        <button
          class="btn btn-primary btn-sm"
          onclick={handleCreateClick}
        >
          <Plus class="h-4 w-4" />
          {createLabel}
        </button>
      {/if}
    </div>
  </div>

  <!-- DataTable -->
  <DataTable
    {data}
    {columns}
    {loading}
    {emptyMessage}
    {pageSize}
    {pageSizeOptions}
    {rowKey}
    {compact}
    {striped}
    selectable={showDelete && ondeleteselected !== undefined}
    selectionMode={showDelete && ondeleteselected !== undefined ? "multiple" : "none"}
    onrowclick={onrowclick}
    onselectionchange={handleSelectionChange}
  />
</div>

<!-- Form modal -->
{#if formModal !== undefined}
  <FormModal
    open={showFormModal}
    title={formModalTitle}
    submitLabel={formModalSubmitLabel}
    loading={formModalLoading}
    onsubmit={handleFormSubmit}
    oncancel={handleFormCancel}
  >
    {#snippet body()}
      {@render formModal()}
    {/snippet}
  </FormModal>
{/if}

<!-- Delete confirmation modal -->
<ConfirmModal
  open={showDeleteConfirm}
  title="Confirm Delete"
  message={deleteMessage}
  confirmLabel="Delete"
  variant="error"
  onconfirm={handleDeleteConfirm}
  oncancel={() => (showDeleteConfirm = false)}
/>
