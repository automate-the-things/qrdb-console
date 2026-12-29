<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  The aggregate section: one function over the metric in buckets of an
  interval, across the page's time range. The page keys it by metric, so a
  new metric starts it afresh.
-->
<script lang="ts">
  import type { AggFunc } from "@qrdb/sdk";
  import { Button, Field, Select, Table, TextInput } from "../ui/index.ts";
  import type { Column } from "../ui/index.ts";
  import { showToast } from "../../stores/toast.svelte.ts";
  import TimeSeriesChart from "./TimeSeriesChart.svelte";
  import {
    AGG_OPTIONS,
    aggName,
    durationHint,
    errMessage,
    formatTimestamp,
    parseDurationNs,
    type TimeSeriesClient,
  } from "./ts.ts";

  let {
    timeSeries,
    metric,
    startNs,
    endNs,
  }: { timeSeries: TimeSeriesClient; metric: string; startNs: number; endNs: number } = $props();

  interface Bucket {
    timestampNs: number;
    value: number;
    count: number;
  }

  // The server's percentile is always the 99th; the shared menu's label does not say so.
  const PERCENTILE = "6";
  const FUNCTION_OPTIONS = AGG_OPTIONS.map((o) => (o.value === PERCENTILE ? { ...o, label: "Percentile (p99)" } : o));

  let fn = $state("1");
  let interval = $state("1m");
  let results: Bucket[] = $state([]);
  let ran = $state(false);
  let loading = $state(false);
  // Whether the last run failed. Distinct from no results, which means the
  // server found no bucket. The toast gives the reason.
  let failed = $state(false);
  let live = true;

  const columns: Column<Bucket>[] = [
    { id: "bucket", label: "Bucket", mono: true, value: (b) => b.timestampNs },
    { id: "value", label: "Value", numeric: true, mono: true, value: (b) => b.value },
    { id: "count", label: "Count", numeric: true, mono: true, value: (b) => b.count },
  ];

  const chartData = $derived(results.map((b) => ({ timestamp: Math.round(b.timestampNs / 1_000_000), value: b.value })));

  async function run(): Promise<void> {
    const intervalNs = parseDurationNs(interval);
    if (interval.trim() !== "" && intervalNs === null) {
      showToast("warning", "Interval must be a duration like 30s, 5m, 1h or 1d.");
      return;
    }
    const requestedStartNs = startNs;
    loading = true;
    try {
      const resp = await timeSeries.aggregate({
        metric,
        startNs: requestedStartNs,
        endNs,
        function: Number(fn) as AggFunc,
        ...(intervalNs !== null ? { intervalNs } : {}),
      });
      if (!live) return;
      // Without an interval the server answers one bucket at time 0: it covers
      // the whole range, so it is dated at the start of the range asked for.
      results = (resp?.results ?? []).map((r) => ({
        timestampNs: !intervalNs && r.timestampNs === 0 ? requestedStartNs : r.timestampNs,
        value: r.value,
        count: r.count,
      }));
      ran = true;
      failed = false;
    } catch (err: unknown) {
      if (!live) return;
      showToast("error", errMessage(err));
      failed = true;
      results = [];
    } finally {
      if (live) loading = false;
    }
  }

  $effect(() => () => {
    live = false;
  });
</script>

<section class="flex flex-col gap-3 rounded-lg border border-pewter bg-felt p-4" aria-labelledby="ts-agg-h" data-testid="ts-aggregate-card">
  <h2 id="ts-agg-h" class="text-sm font-semibold text-bone">Aggregate</h2>
  <form
    class="flex flex-wrap items-end gap-3"
    onsubmit={(e) => {
      e.preventDefault();
      void run();
    }}
  >
    <div class="w-40">
      <Field label="Function">
        {#snippet control(a)}<Select {...a} options={FUNCTION_OPTIONS} bind:value={fn} data-testid="ts-agg-function" />{/snippet}
      </Field>
    </div>
    <div class="w-56">
      <Field label="Interval" hint={durationHint(interval)}>
        {#snippet control(a)}<TextInput {...a} mono placeholder="1m" bind:value={interval} data-testid="ts-agg-interval" />{/snippet}
      </Field>
    </div>
    <Button variant="primary" type="submit" busy={loading} data-testid="ts-agg-run">Aggregate</Button>
  </form>
  <p class="text-xs text-lichen">Uses the selected time range.</p>

  {#if failed}
    <p class="text-sm text-wax-fg" data-testid="ts-agg-error">The aggregate failed, so there is no result to show.</p>
  {:else if ran}
    {#if results.length === 0}
      <p class="text-sm text-lichen" data-testid="ts-agg-empty">No buckets.</p>
    {:else}
      <TimeSeriesChart data={chartData} size="sm" series={2} label="{metric} {aggName(Number(fn))} by bucket" />
      <Table caption="Aggregate buckets" {columns} rows={results} rowkey={(b) => String(b.timestampNs)} data-testid="ts-agg-results">
        {#snippet cell(b, col)}
          {#if col.id === "bucket"}
            <span class="text-bone">{formatTimestamp(b.timestampNs / 1_000_000)}</span>
            <span class="block text-lichen">{b.timestampNs} ns</span>
          {:else if col.id === "value"}
            <span data-testid="ts-agg-value">{b.value}</span>
          {:else}
            {b.count}
          {/if}
        {/snippet}
      </Table>
    {/if}
  {/if}
</section>
