<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  Watch: start watches on a key or a prefix, list the active ones and
  stream their change events.
-->
<script lang="ts">
  import type { Client, EventType, WatchOptions } from "@qrdb/sdk";
  import { Eye, Play, Trash2, X } from "@lucide/svelte";
  import { Button, EmptyState, Field, IconButton, Table, TextInput, Toggle } from "../../components/ui/index.ts";
  import type { Column } from "../../components/ui/index.ts";
  import {
    addWatch,
    cancelAllWatches,
    cancelWatch,
    clearEvents,
    endWatch,
    eventsOf,
    pushEvents,
    watchesOf,
  } from "../../stores/watch.svelte.ts";
  import type { BufferedWatchEvent } from "../../stores/watch.svelte.ts";
  import { connManagerStore } from "../../stores/connection-manager.svelte.ts";
  import { showToast } from "../../stores/toast.svelte.ts";

  let { client, database }: { client: Client; database: string } = $props();

  const EVENT_TYPE_LABELS = new Map<EventType, string>([
    [0, "PUT"],
    [1, "DELETE"],
  ]);

  let watchKey = $state("");
  let startRevision = $state("");
  let isPrefix = $state(false);
  let keyError = $state("");
  let loading = $state(false);

  // Watches run on across a server switch: each server shows its own.
  const profileId = $derived(connManagerStore.activeProfileId);
  const watches = $derived(watchesOf(profileId));
  const watchCount = $derived(watches.length);
  const rows = $derived(eventsOf(profileId).map((e, i) => ({ ...e, seq: i })));

  const columns: Column<BufferedWatchEvent & { seq: number }>[] = [
    { id: "time", label: "Time", sortable: true, numeric: true, width: "w-36", value: (r) => formatTimestamp(r.timestamp) },
    { id: "type", label: "Type", sortable: true, width: "w-24", value: (r) => r.type },
    { id: "key", label: "Key", sortable: true, mono: true, value: (r) => r.key },
    { id: "value", label: "Value", mono: true, value: (r) => r.value ?? "" },
  ];

  function eventTypeLabel(type: EventType): string {
    return EVENT_TYPE_LABELS.get(type) ?? `UNKNOWN(${type})`;
  }

  function formatTimestamp(ts: number): string {
    return new Date(ts).toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
    });
  }

  function truncateKey(key: string, maxLen = 24): string {
    return key.length > maxLen ? `${key.slice(0, maxLen)}…` : key;
  }

  async function startWatch(): Promise<void> {
    const key = watchKey;
    if (key.trim() === "") {
      keyError = "Key or prefix is required.";
      return;
    }
    keyError = "";
    loading = true;
    // Taken before the wait: the user can open another database or server meanwhile.
    const watched = { profileId, database, key, isPrefix };
    try {
      const rev = Number(startRevision);
      const opts: WatchOptions = Number.isInteger(rev) && rev > 0 ? { startRevision: rev } : {};
      const handle = watched.isPrefix ? await client.watch.watchPrefix(key, opts) : await client.watch.watch(key, opts);
      const id = addWatch(handle, watched);
      handle.onEvent((events) => {
        pushEvents(
          id,
          events.map((evt) => ({ type: eventTypeLabel(evt.type), key: evt.kv.key, value: evt.kv.value })),
          watched.profileId,
        );
      });
      handle.onCancel(({ cancelReason }) => {
        if (!endWatch(id)) return;
        showToast("warning", `Watch on "${key}" ended${cancelReason ? `: ${cancelReason}` : "."}`);
      });
      watchKey = "";
      startRevision = "";
      showToast("success", "Watch started successfully.");
    } catch (err: unknown) {
      showFailure(err);
    } finally {
      loading = false;
    }
  }

  function showFailure(err: unknown): void {
    showToast("error", err instanceof Error ? err.message : String(err));
  }
</script>

<div class="flex flex-col gap-6">
  <header>
    <h1 class="text-2xl font-semibold text-bone">Watch</h1>
    <p class="mt-1 text-sm text-lichen">Stream change events for a key or a key prefix as they happen.</p>
  </header>

  <form
    class="flex flex-wrap items-end gap-3 rounded-lg border border-pewter bg-felt p-4"
    aria-label="Start a watch"
    onsubmit={(e) => {
      e.preventDefault();
      void startWatch();
    }}
  >
    <div class="w-full max-w-xs">
      <Field label={isPrefix ? "Key prefix" : "Key"} error={keyError}>
        {#snippet control(a)}
          <TextInput {...a} mono placeholder={isPrefix ? "Key prefix..." : "Exact key..."} bind:value={watchKey} />
        {/snippet}
      </Field>
    </div>
    <div class="w-32">
      <Field label="Start revision">
        {#snippet control(a)}<TextInput {...a} type="number" min="1" placeholder="Start rev" bind:value={startRevision} />{/snippet}
      </Field>
    </div>
    <div class="pb-1.5">
      <Toggle label="Prefix" bind:checked={isPrefix} />
    </div>
    <Button variant="primary" type="submit" icon={Play} busy={loading}>Start watch</Button>
  </form>

  {#if watchCount > 0}
    <section class="flex flex-wrap items-center gap-2" aria-label="Active watches">
      <span class="text-xs font-medium text-lichen">{watchCount} active watch{watchCount !== 1 ? "es" : ""}</span>
      <ul class="flex flex-wrap items-center gap-2">
        {#each watches as w (w.id)}
          <li class="flex items-center gap-1.5 rounded-full border border-pewter bg-felt py-0.5 pl-3 pr-1 text-xs">
            <span class="font-mono text-bone">{truncateKey(w.key)}</span>
            {#if w.isPrefix}<span class="text-lichen">prefix</span>{/if}
            <span class="text-lichen">{w.database}</span>
            {#if w.error}<span class="text-error" data-testid="watch-cancel-error">Not cancelled: {w.error}</span>{/if}
            <IconButton icon={X} size="sm" label="Cancel watch {w.key}" onclick={() => void cancelWatch(w.id, profileId).catch(showFailure)} />
          </li>
        {/each}
      </ul>
      <Button variant="ghost" size="sm" onclick={() => void cancelAllWatches(profileId).catch(showFailure)}>Cancel all</Button>
    </section>
  {/if}

  <section class="flex flex-col gap-2">
    <div class="flex justify-end">
      <Button variant="ghost" size="sm" icon={Trash2} onclick={() => clearEvents(profileId)}>Clear events</Button>
    </div>
    <Table
      caption="Events"
      {columns}
      {rows}
      rowkey={(r) => `${r.watchId}-${r.timestamp}-${r.seq}`}
      pageSize={25}
      data-testid="watch-events"
    >
      {#snippet empty()}
        <EmptyState
          icon={Eye}
          title="Waiting for events"
          description="Start a watch, then write to a matching key to see its events here."
        />
      {/snippet}
    </Table>
  </section>
</div>
