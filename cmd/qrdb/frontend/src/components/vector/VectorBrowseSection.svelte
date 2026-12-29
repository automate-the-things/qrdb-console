<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  The browse section: one namespace's vectors, selection and bulk delete.
  The page keys it by namespace and opens the vector sheet on a row click.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { Hexagon, Layers, Plus, Trash2 } from "@lucide/svelte";
  import { Button, ConfirmDialog, EmptyState, Table } from "../ui/index.ts";
  import type { Column } from "../ui/index.ts";
  import { showToast } from "../../stores/toast.svelte.ts";
  import { errMessage, unsafeNumericId, type VectorClient } from "./vector.ts";

  let {
    vector,
    namespace,
    dimension,
    onopen,
    onupsert,
    onbatch,
    onlisted,
  }: {
    vector: VectorClient;
    namespace: string;
    /** The namespace width; the list route omits the values. */
    dimension: number;
    /** A row click, with the id exactly as the list sent it. */
    onopen: (rawId: unknown) => void;
    onupsert: () => void;
    onbatch: () => void;
    /** After every list, so the page re-reads the namespace info. */
    onlisted: () => void;
  } = $props();

  interface VectorRow {
    index: number;
    id: string;
    rawId: unknown;
    /** The width of the values sent, or 0: the list route omits them. */
    dimensions: number;
    metadata: string;
  }

  const SELECT_COLUMN = "select";

  let rows: VectorRow[] = $state([]);
  let loading = $state(false);
  let loadingMore = $state(false);
  /** Whether the newest load failed. */
  let failed = $state(false);
  /** The next page's cursor as the server sent it, or null after the last page. */
  let nextCursor: unknown = $state(null);
  /** Counts the loads: an answer applies only while its load is the newest. */
  let gen = 0;
  let selected = $state(new Set<string>());
  let bulkDeleteOpen = $state(false);
  let live = true;

  /** The cursor is a uint64 sent as a JSON number: a rounded one names another place. */
  const cursorUnsafe = $derived(unsafeNumericId(nextCursor) !== null);
  const allSelected = $derived(rows.length > 0 && rows.every((r) => selected.has(r.id)));

  const columns: Column<VectorRow>[] = [
    { id: SELECT_COLUMN, label: "Select", width: "w-10", value: () => "" },
    { id: "index", label: "#", numeric: true, mono: true, width: "w-12", sortable: true, value: (r) => r.index },
    { id: "id", label: "ID", sortable: true, mono: true, value: (r) => r.id },
    { id: "dimensions", label: "Dimensions", numeric: true, sortable: true, value: (r) => r.dimensions || dimension },
    { id: "metadata", label: "Metadata", mono: true, value: (r) => r.metadata },
  ];

  function toRows(vectors: readonly unknown[], offset: number): VectorRow[] {
    return vectors.map((raw, i) => {
      const v = raw as Record<string, unknown>;
      return {
        index: offset + i + 1,
        id: String(v.id ?? ""),
        rawId: v.id,
        dimensions: (v.vector as number[] | null | undefined)?.length ?? 0,
        metadata: JSON.stringify(v.metadata ?? {}),
      };
    });
  }

  /** The row's key. Rounded IDs can be equal for two vectors, so their place tells them apart. */
  function rowKey(r: VectorRow): string {
    return unsafeNumericId(r.rawId) === null ? r.id : `${r.id}#${r.index}`;
  }

  /** Reads the list from its first page. */
  export async function load(): Promise<void> {
    const g = ++gen;
    loading = true;
    loadingMore = false;
    try {
      const resp = await vector.listVectors({ namespace });
      if (!live || g !== gen) return;
      rows = toRows(resp.vectors, 0);
      nextCursor = resp.nextCursor ?? null;
      failed = false;
      const ids = new Set(rows.map((r) => r.id));
      selected = new Set([...selected].filter((id) => ids.has(id)));
    } catch (err: unknown) {
      if (!live || g !== gen) return;
      showToast("error", errMessage(err));
      failed = true;
    } finally {
      if (live && g === gen) loading = false;
    }
    if (live && g === gen) onlisted();
  }

  /** Adds the next page. A reload that starts meanwhile drops it. */
  async function loadMore(): Promise<void> {
    if (nextCursor === null || cursorUnsafe) return;
    const g = gen;
    loadingMore = true;
    try {
      const resp = await vector.listVectors({ namespace, cursor: String(nextCursor) });
      if (!live || g !== gen) return;
      const known = new Set(rows.map(rowKey));
      rows = [...rows, ...toRows(resp.vectors, rows.length).filter((r) => !known.has(rowKey(r)))];
      nextCursor = resp.nextCursor ?? null;
    } catch (err: unknown) {
      if (!live || g !== gen) return;
      showToast("error", errMessage(err));
    } finally {
      if (live && g === gen) loadingMore = false;
    }
  }

  /**
   * Asks to delete the selection, unless it holds an ID the list route has
   * rounded: that row may stand for another vector, so nothing is deleted
   * and the selection stays.
   */
  function askBulkDelete(): void {
    const unsafe = [...selected].find((id) => unsafeNumericId(id) !== null);
    if (unsafe !== undefined) {
      showToast(
        "error",
        `Vector id ${unsafe} exceeds the largest exact numeric id (${Number.MAX_SAFE_INTEGER}); the list cannot identify it exactly, so nothing was deleted.`,
      );
      return;
    }
    bulkDeleteOpen = true;
  }

  async function confirmBulkDelete(): Promise<void> {
    bulkDeleteOpen = false;
    const ids = [...selected];
    if (ids.length === 0) return;
    loading = true;
    try {
      const resp = await vector.batchDeleteVectors({ namespace, ids });
      if (!live) return;
      if (resp.failed > 0) {
        const detail = (resp.errors ?? []).map((e) => `${e.id}: ${e.error}`).join("; ");
        showToast("warning", `Deleted ${resp.deleted}, failed ${resp.failed}${detail ? ` (${detail})` : ""}`);
      } else {
        showToast("success", `Deleted ${resp.deleted} vector${resp.deleted !== 1 ? "s" : ""}`);
      }
      selected = new Set();
    } catch (err: unknown) {
      if (!live) return;
      showToast("error", errMessage(err));
    } finally {
      if (live) loading = false;
    }
    if (live) await load();
  }

  function toggle(id: string, on: boolean): void {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    selected = next;
  }

  // The page keys this section by namespace: one list on mount.
  $effect(() => {
    untrack(() => void load());
    return () => {
      live = false;
    };
  });
</script>

<div class="flex flex-col gap-3">
  <div class="flex min-h-8 flex-wrap items-center gap-3 text-sm text-lichen" data-testid="vector-selection">
    {#if rows.length > 0}
      <label class="flex items-center gap-2">
        <input
          type="checkbox"
          class="size-4 accent-verdigris"
          aria-label="Select all rows"
          checked={allSelected}
          indeterminate={selected.size > 0 && !allSelected}
          onchange={(ev) => (selected = ev.currentTarget.checked ? new Set(rows.map((r) => r.id)) : new Set())}
        />
        <span>Select all</span>
      </label>
    {/if}
    {#if selected.size > 0}
      <span class="tabular-nums">{selected.size} selected</span>
      <Button variant="danger" size="sm" icon={Trash2} onclick={askBulkDelete}>Delete {selected.size} selected</Button>
      <Button variant="ghost" size="sm" onclick={() => (selected = new Set())}>Clear selection</Button>
    {/if}
    <div class="ml-auto flex items-center gap-2">
      <Button size="sm" icon={Layers} onclick={onbatch}>Batch upsert</Button>
      <Button size="sm" variant="primary" icon={Plus} onclick={onupsert}>Upsert vector</Button>
    </div>
  </div>

  {#if failed && rows.length > 0}
    <p class="text-sm text-lichen" role="status">Could not refresh the vectors. This is the last list that loaded.</p>
  {/if}

  <Table
    caption="Vectors"
    {columns}
    {rows}
    rowkey={rowKey}
    filterable
    pageSize={25}
    onrowclick={(r) => onopen(r.rawId)}
    data-testid="vector-table"
  >
    {#snippet cell(r, col)}
      {#if col.id === SELECT_COLUMN}
        <input
          type="checkbox"
          class="size-4 accent-verdigris"
          aria-label="Select {r.id}"
          checked={selected.has(r.id)}
          onclick={(ev) => ev.stopPropagation()}
          onchange={(ev) => toggle(r.id, ev.currentTarget.checked)}
        />
      {:else}
        <span class="line-clamp-2 break-all">{col.value?.(r)}</span>
      {/if}
    {/snippet}
    {#snippet empty()}
      {#if failed}
        <EmptyState
          icon={Hexagon}
          title="Could not load vectors"
          description="The server did not return the list, so it is not known which vectors exist."
          actionLabel="Retry"
          onaction={() => void load()}
        />
      {:else if !loading}
        <EmptyState
          icon={Hexagon}
          title="No vectors"
          description="No vectors found. Upsert a vector to get started."
          actionLabel="Upsert vector"
          actionIcon={Plus}
          onaction={onupsert}
        />
      {/if}
    {/snippet}
  </Table>

  {#if nextCursor !== null}
    <div class="flex flex-wrap items-center gap-3 text-sm text-lichen">
      {#if cursorUnsafe}
        <span role="status">{rows.length} vectors are listed. There are more, but this page cannot ask for them exactly.</span>
      {:else}
        <span role="status">{rows.length} vectors are listed. There are more.</span>
        <!-- After a failed refresh the rows are old, and a new page would not belong to them. -->
        <Button size="sm" busy={loadingMore} disabled={loading || failed} onclick={() => void loadMore()}>Load more</Button>
      {/if}
    </div>
  {/if}
</div>

<ConfirmDialog
  open={bulkDeleteOpen}
  title="Delete selected vectors"
  message={`Delete ${selected.size} selected vectors from namespace "${namespace}"? This cannot be undone.`}
  confirmLabel="Delete"
  danger
  onconfirm={confirmBulkDelete}
  oncancel={() => (bulkDeleteOpen = false)}
  data-testid="vector-bulk-delete-confirm"
/>
