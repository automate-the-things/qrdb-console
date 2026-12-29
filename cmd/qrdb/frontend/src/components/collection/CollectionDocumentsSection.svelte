<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  One collection's documents: a table with a column per field, the detail
  sheet (read through getDocument, so it shows the stored document), insert
  and edit, delete and bulk delete. Sheets live under ?sheet=coll-doc-*.
-->
<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { FileText, Pencil, Plus, RefreshCw, Trash2 } from "@lucide/svelte";
  import { Button, ConfirmDialog, EmptyState, Sheet, Table } from "../ui/index.ts";
  import type { Column } from "../ui/index.ts";
  import { connectionMark } from "../../stores/connection-manager.svelte.ts";
  import { showToast } from "../../stores/toast.svelte.ts";
  import { withRetry } from "../../lib/retry.ts";
  import { closeSheet, openSheet, routerStore } from "../../lib/router/index.ts";
  import { bulkDeleteMessage, deleteDocument, deleteDocuments } from "./bulk-delete.ts";
  import type { CollectionPlace, DocumentsSource } from "./bulk-delete.ts";
  import DocumentFormSheet from "./DocumentFormSheet.svelte";
  import { DOC_SHEET, EDIT_DOC_PREFIX, INSERT_DOC_SHEET } from "./types.ts";
  import type { CollectionClient, CollectionInfo, DocumentResponse } from "./types.ts";

  let {
    collections,
    database,
    collection,
    documentCount = $bindable(0),
    documentTotal = $bindable(0),
    onchanged,
  }: {
    collections: CollectionClient;
    database: string;
    collection: CollectionInfo;
    /** The number of listed documents, for the page header. */
    documentCount?: number;
    /** The number of documents in the collection, listed or not. */
    documentTotal?: number;
    /** Called after a write, so the page re-reads the collection's metadata. */
    onchanged: () => void;
  } = $props();

  const SELECT_COLUMN = "select";
  /** Documents asked for at first, and by each Load more. */
  const PAGE = 100;

  let documents: DocumentResponse[] = $state([]);
  let loading = $state(false);
  // The list is one page from the start, made longer by Load more, so a reload
  // after a write lists the same documents again.
  let limit = PAGE;
  let more = $state(false);
  let selected = $state(new Set<string>());
  let current: DocumentResponse | null = $state(null);
  let saving = $state(false);
  let deleteTarget: { id: string; from: DocumentsSource } | null = $state.raw(null);
  let bulkDeleteOpen = $state(false);

  const docSheetPrefix = $derived(`${DOC_SHEET}${collection.name}/`);
  const editSheetPrefix = $derived(`${EDIT_DOC_PREFIX}${collection.name}/`);
  /** The document the edit route names, or null when the route is no edit sheet of this collection. */
  const editRouteId = $derived(
    routerStore.sheet.startsWith(editSheetPrefix) ? routerStore.sheet.slice(editSheetPrefix.length) : null,
  );
  const showForm = $derived(routerStore.sheet === INSERT_DOC_SHEET || editRouteId !== null);
  /** The edit route's document is loaded. */
  const editing = $derived.by(() => editRouteId !== null && current !== null && current.id === editRouteId);
  const allSelected = $derived(documents.length > 0 && documents.every((d) => selected.has(d.id)));

  const columns = $derived.by((): Column<DocumentResponse>[] => {
    const fields = new Set<string>();
    for (const doc of documents) {
      if (doc.document) for (const k of Object.keys(doc.document)) fields.add(k);
    }
    return [
      { id: SELECT_COLUMN, label: "Select", width: "w-10", value: () => "" },
      { id: "id", label: "ID", sortable: true, mono: true, value: (d) => d.id },
      ...[...fields].sort().map(
        (k): Column<DocumentResponse> => ({
          id: `field_${k}`,
          label: k,
          sortable: true,
          value: (d) => {
            const v = d.document?.[k];
            if (v === undefined || v === null) return "";
            return typeof v === "object" ? JSON.stringify(v) : String(v);
          },
        }),
      ),
    ];
  });

  function errText(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  /** Where the listed documents came from: a bulk delete goes nowhere else. */
  let source: DocumentsSource | null = null;
  /** Where the open document came from: its delete goes nowhere else. */
  let currentSource: DocumentsSource | null = null;
  let closed = false;
  onDestroy(() => (closed = true));
  const shownPlace = (): CollectionPlace | null => (closed ? null : { database, collection: collection.name });

  // loadSeq drops the answer or the error of a list a newer one superseded.
  let loadSeq = 0;
  let settledSeq = 0;
  export async function load(size = limit): Promise<void> {
    const seq = ++loadSeq;
    const req = { database, collection: collection.name, page_size: size };
    const asked: DocumentsSource = { database, collection: collection.name, loadedOn: connectionMark() };
    loading = true;
    try {
      const resp = await withRetry(() => collections.listDocuments(req));
      if (seq !== loadSeq) return;
      limit = size;
      // The rows ticked before belong to an earlier connection.
      if (source?.loadedOn !== asked.loadedOn) selected = new Set();
      source = asked;
      documents = resp.documents ?? [];
      // The desktop answers with an empty token, or none, for the whole list.
      more = (resp.next_page_token ?? "") !== "";
      documentTotal = more ? (resp.total_count ?? documents.length) : documents.length;
    } catch (err: unknown) {
      if (seq !== loadSeq) return;
      showToast("error", errText(err));
      // A Load more that fails leaves the shorter list as it was.
      if (size === limit) {
        documents = [];
        more = false;
        documentTotal = 0;
      }
    } finally {
      if (seq === loadSeq) {
        settledSeq = seq;
        loading = false;
        documentCount = documents.length;
        const ids = new Set(documents.map((d) => d.id));
        selected = new Set([...selected].filter((id) => ids.has(id)));
      }
    }
  }

  // fetchSeq and the captured database/collection drop a document read that
  // a newer read or another selection superseded, so a sheet labelled with
  // collection B never shows a document read from collection A.
  let fetchSeq = 0;
  // view = false loads the document for the edit sheet without opening its view sheet.
  async function openDocument(id: string, view = true): Promise<void> {
    const seq = ++fetchSeq;
    const ctx = { db: database, coll: collection.name };
    const asked: DocumentsSource = { database, collection: collection.name, loadedOn: connectionMark() };
    const live = (): boolean => seq === fetchSeq && database === ctx.db && collection.name === ctx.coll;
    try {
      const doc = await collections.getDocument(ctx.db, ctx.coll, id);
      if (!live()) return;
      current = doc;
      currentSource = asked;
      if (view && routerStore.sheet !== `${docSheetPrefix}${id}`) openSheet(`${docSheetPrefix}${id}`);
    } catch (err: unknown) {
      if (!live()) return;
      showToast("error", errText(err));
      if (routerStore.sheet.startsWith(DOC_SHEET) || routerStore.sheet.startsWith(EDIT_DOC_PREFIX)) closeSheet();
    }
  }

  async function save(doc: Record<string, unknown>): Promise<void> {
    // An edit sheet only ever updates its own document: never insert from it.
    const routeId = editRouteId;
    if (routeId !== null && (current === null || current.id !== routeId)) {
      showToast("error", `Document ${routeId} is not loaded yet.`);
      return;
    }
    const editId = routeId;
    saving = true;
    try {
      if (editId !== null) {
        await collections.updateDocument({ database, collection: collection.name, id: editId, document: doc });
        showToast("success", `Document ${editId} updated.`);
      } else {
        await collections.insertDocument({ database, collection: collection.name, document: doc });
        showToast("success", "Document inserted.");
      }
      closeSheet();
      await load();
      onchanged();
    } catch (err: unknown) {
      showToast("error", errText(err));
    } finally {
      saving = false;
    }
  }

  async function confirmDelete(): Promise<void> {
    if (deleteTarget === null) return;
    const { id, from } = deleteTarget;
    deleteTarget = null;
    loading = true;
    try {
      const answer = await deleteDocument(collections, id, from, shownPlace, connectionMark);
      if (answer.sent) showToast("success", `Document ${id} deleted.`);
      else {
        showToast(
          "warning",
          `Document ${id} was not deleted because the server, database or collection changed since it was opened.`,
        );
      }
      // What is shown now is not this delete's to change.
      if (answer.connectionChanged) return;
      if (current?.id === id && routerStore.sheet.startsWith(DOC_SHEET)) closeSheet();
      await load();
      onchanged();
    } catch (err: unknown) {
      showToast("error", errText(err));
    } finally {
      loading = settledSeq !== loadSeq;
    }
  }

  function askDelete(): void {
    if (current !== null && currentSource !== null) deleteTarget = { id: current.id, from: currentSource };
  }

  async function confirmBulkDelete(): Promise<void> {
    bulkDeleteOpen = false;
    if (source === null) return;
    loading = true;
    const answer = await deleteDocuments(
      collections,
      [...selected],
      source,
      shownPlace,
      connectionMark,
    );
    const { level, text } = bulkDeleteMessage(answer);
    showToast(level, text);
    // What is shown now is not this batch's to change.
    if (answer.connectionChanged) {
      loading = settledSeq !== loadSeq;
      return;
    }
    selected = new Set();
    if (routerStore.sheet.startsWith(DOC_SHEET)) closeSheet();
    await load();
    onchanged();
  }

  function toggle(id: string, on: boolean): void {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    selected = next;
  }

  // Another database or collection: drop pending reads, the selection and
  // any open document, and list the new collection's documents.
  // The names are derived, because a write replaces the collection object and
  // that alone must not start the list again.
  const databaseName = $derived(database);
  const collectionName = $derived(collection.name);
  $effect(() => {
    void databaseName;
    void collectionName;
    untrack(() => {
      fetchSeq++;
      current = null;
      selected = new Set();
      documents = [];
      more = false;
      limit = PAGE;
      void load();
    });
  });

  // The URL drives the open document: a deep link opens it and Back closes it.
  $effect(() => {
    const sheet = routerStore.sheet;
    untrack(() => {
      if (sheet.startsWith(docSheetPrefix)) {
        const id = sheet.slice(docSheetPrefix.length);
        if (current?.id !== id) void openDocument(id);
      } else if (sheet.startsWith(editSheetPrefix)) {
        const id = sheet.slice(editSheetPrefix.length);
        if (current?.id !== id) {
          current = null;
          void openDocument(id, false);
        }
      } else {
        current = null;
      }
    });
  });
</script>

<div class="flex flex-col gap-3">
  <div class="flex min-h-8 items-center gap-3 text-sm text-lichen" data-testid="document-selection">
    {#if documents.length > 0}
      <label class="flex items-center gap-2">
        <input
          type="checkbox"
          class="size-4 accent-verdigris"
          aria-label="Select all rows"
          checked={allSelected}
          indeterminate={selected.size > 0 && !allSelected}
          onchange={(ev) => (selected = ev.currentTarget.checked ? new Set(documents.map((d) => d.id)) : new Set())}
        />
        <span>Select all</span>
      </label>
    {/if}
    {#if selected.size > 0}
      <span class="tabular-nums">{selected.size} selected</span>
      <Button variant="danger" size="sm" icon={Trash2} onclick={() => (bulkDeleteOpen = true)}>Delete {selected.size} selected</Button>
      <Button variant="ghost" size="sm" onclick={() => (selected = new Set())}>Clear selection</Button>
    {/if}
    <div class="ml-auto flex items-center gap-2">
      <Button size="sm" icon={RefreshCw} busy={loading} onclick={() => void load()} aria-label="Refresh documents">Refresh</Button>
      <Button size="sm" variant="primary" icon={Plus} onclick={() => openSheet(INSERT_DOC_SHEET)}>Insert</Button>
    </div>
  </div>

  <Table
    caption="Documents"
    {columns}
    rows={documents}
    rowkey={(d) => d.id}
    pageSize={25}
    onrowclick={(d) => void openDocument(d.id)}
    data-testid="document-table"
  >
    {#snippet cell(d, col)}
      {#if col.id === SELECT_COLUMN}
        <input
          type="checkbox"
          class="size-4 accent-verdigris"
          aria-label="Select {d.id}"
          checked={selected.has(d.id)}
          onclick={(ev) => ev.stopPropagation()}
          onchange={(ev) => toggle(d.id, ev.currentTarget.checked)}
        />
      {:else}
        <span class="line-clamp-2 break-all">{col.value?.(d)}</span>
      {/if}
    {/snippet}
    {#snippet empty()}
      {#if !loading}
        <EmptyState icon={FileText} title="No documents" description="Insert a document to store it in this collection." />
      {/if}
    {/snippet}
  </Table>
  {#if more}
    <div class="flex justify-center">
      <Button size="sm" busy={loading} onclick={() => void load(limit + PAGE)}>Load more</Button>
    </div>
  {/if}
</div>

<Sheet
  open={routerStore.sheet.startsWith(docSheetPrefix) && current !== null}
  title="Document details"
  onclose={() => closeSheet()}
  data-testid="document-detail-sheet"
>
  {#if current !== null}
    <div class="flex flex-col gap-5">
      <div>
        <h3 class="mb-1 text-xs text-lichen">Document ID</h3>
        <p class="break-all rounded-sm bg-basalt px-3 py-2 font-mono text-sm text-bone">{current.id}</p>
      </div>
      <div>
        <h3 class="mb-1 text-xs text-lichen">Document body</h3>
        <pre
          class="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-sm bg-basalt px-3 py-2 font-mono text-sm text-bone"
          data-testid="document-detail-body">{JSON.stringify(current.document, null, 2)}</pre>
      </div>
      <div>
        <h3 class="mb-1 text-xs text-lichen">Collection</h3>
        <p class="rounded-sm bg-basalt px-3 py-2 text-sm text-bone">{collection.name}</p>
      </div>
    </div>
  {/if}
  {#snippet footer()}
    <Button icon={Pencil} onclick={() => current !== null && openSheet(`${editSheetPrefix}${current.id}`)}>Edit</Button>
    <Button variant="danger" icon={Trash2} onclick={askDelete}>Delete</Button>
  {/snippet}
</Sheet>

<DocumentFormSheet
  open={showForm}
  editId={editing && current !== null ? current.id : null}
  initial={editing && current !== null ? current.document : {}}
  schema={collection.schema ?? {}}
  busy={saving}
  onclose={() => closeSheet()}
  onsave={(doc) => void save(doc)}
/>

<ConfirmDialog
  open={deleteTarget !== null}
  title="Delete document"
  message={`Delete document ${deleteTarget?.id ?? ""}? This cannot be undone.`}
  confirmLabel="Delete"
  danger
  onconfirm={confirmDelete}
  oncancel={() => (deleteTarget = null)}
  data-testid="document-delete-confirm"
/>

<ConfirmDialog
  open={bulkDeleteOpen}
  title="Delete selected documents"
  message={`Delete ${selected.size} selected documents? This cannot be undone.`}
  confirmLabel="Delete"
  danger
  onconfirm={confirmBulkDelete}
  oncancel={() => (bulkDeleteOpen = false)}
  data-testid="document-bulk-delete-confirm"
/>
