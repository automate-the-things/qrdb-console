<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  Time series: the database's metrics, then one metric's points over a time
  range with its aggregate, rich query and retention sections. The metric
  is at ?sheet=ts-metric-<metric>, a point at
  ?sheet=ts-point-<metric>/<ns>[/<tags>] and the write sheet at
  ?sheet=ts-write.
-->
<script lang="ts">
  import type { Client } from "@qrdb/sdk";
  import { untrack } from "svelte";
  import { AreaChart, ArrowLeft, LineChart, Plus, RefreshCw, ScatterChart, Trash2, TrendingUp } from "@lucide/svelte";
  import {
    Button,
    ConfirmDialog,
    EmptyState,
    Field,
    IconButton,
    Sheet,
    Table,
    TextInput,
    Toggle,
  } from "../../components/ui/index.ts";
  import type { Column } from "../../components/ui/index.ts";
  import { closeSheet, openSheet, routerStore } from "../../lib/router/index.ts";
  import { showToast } from "../../stores/toast.svelte.ts";
  import TimeSeriesChart from "../../components/timeseries/TimeSeriesChart.svelte";
  import TimeSeriesAggregateSection from "../../components/timeseries/TimeSeriesAggregateSection.svelte";
  import TimeSeriesRichQuerySection from "../../components/timeseries/TimeSeriesRichQuerySection.svelte";
  import TimeSeriesRetentionSection from "../../components/timeseries/TimeSeriesRetentionSection.svelte";
  import TimeSeriesWriteSheet from "../../components/timeseries/TimeSeriesWriteSheet.svelte";
  import {
    METRIC_SHEET,
    POINT_SHEET,
    WRITE_SHEET,
    errMessage,
    formatTags,
    formatTimestamp,
    fromDateTimeLocal,
    toDateTimeLocal,
    type TimeSeriesRow,
  } from "../../components/timeseries/ts.ts";

  let { client }: { client: Client } = $props();

  const timeSeries = $derived(client.timeSeries);

  const PRESETS = [
    { label: "1h", ms: 3_600_000 },
    { label: "6h", ms: 21_600_000 },
    { label: "24h", ms: 86_400_000 },
    { label: "7d", ms: 604_800_000 },
    { label: "30d", ms: 2_592_000_000 },
  ];
  const CHART_TYPES = [
    { value: "line", label: "Line chart", icon: LineChart },
    { value: "area", label: "Area chart", icon: AreaChart },
    { value: "scatter", label: "Scatter chart", icon: ScatterChart },
  ] as const;

  /** The range a metric opens with: the last hour. */
  const DEFAULT_PRESET_MS = 3_600_000;
  /** The metrics request's limit. The answer has no total: a full one may be cut. */
  const METRICS_LIMIT = 1000;

  interface MetricRow {
    name: string;
  }

  let metrics: string[] = $state([]);
  let loading = $state(false);
  let prefix = $state("");
  let metricsFailed = $state(false);
  let metricsGen = 0;
  /** The prefix the listed metrics answer, or null when none loaded. */
  let metricsQuery: string | null = null;
  /** The client the listed metrics came from: each database has its own. */
  let metricsSource: typeof timeSeries = null;

  let selected: string | null = $state(null);
  let points: TimeSeriesRow[] = $state([]);
  let pointsLoading = $state(false);
  let pointsFailed = $state(false);
  let pointsGen = 0;
  /** The range the listed points answer, or null when none loaded. */
  let pointsQuery: string | null = null;
  /** The client the listed points came from. */
  let pointsSource: typeof timeSeries = null;

  /** The preset in use, which ends now at every load; null for a custom range. */
  let presetMs: number | null = $state(DEFAULT_PRESET_MS);
  let rangeStartMs = $state(Date.now() - DEFAULT_PRESET_MS);
  let rangeEndMs = $state(Date.now());
  let rangeStartInput = $state("");
  let rangeEndInput = $state("");

  let showChart = $state(true);
  let chartType: "line" | "area" | "scatter" = $state("line");

  let deleteTarget: string | null = $state(null);

  const metricRows = $derived(metrics.map((name): MetricRow => ({ name })));
  const chartData = $derived(points.map((p) => ({ timestamp: Math.round(p.timestampNs / 1_000_000), value: p.value })));
  const startNs = $derived(rangeStartMs * 1_000_000);
  const endNs = $derived(rangeEndMs * 1_000_000);

  /**
   * A point's tags as one text: sorted by key and encoded, so it holds no "/"
   * and always an "=". Empty for a point without tags.
   */
  function tagsKey(tags: TimeSeriesRow["tags"]): string {
    return tags
      .map((t) => `${encodeURIComponent(t.key)}=${encodeURIComponent(t.value)}`)
      .sort()
      .join("&");
  }

  /** <metric>/<ns>, then /<tags> for a point that has tags: the points of one time differ in them. */
  function pointName(p: TimeSeriesRow): string {
    const tags = tagsKey(p.tags);
    return `${p.metric}/${p.timestampNs}${tags === "" ? "" : `/${tags}`}`;
  }

  const pointRef = $derived.by((): { metric: string; ns: number; tags: string } | null => {
    const s = routerStore.sheet;
    if (!s.startsWith(POINT_SHEET)) return null;
    let rest = s.slice(POINT_SHEET.length);
    let at = rest.lastIndexOf("/");
    let tags = "";
    // The timestamp holds no "=", so a last part with one is the tags.
    if (rest.slice(at + 1).includes("=")) {
      tags = rest.slice(at + 1);
      rest = rest.slice(0, Math.max(at, 0));
      at = rest.lastIndexOf("/");
    }
    if (at <= 0) return null;
    const ns = Number(rest.slice(at + 1));
    // Nanosecond timestamps pass 2^53, so not isSafeInteger: the sheet holds
    // the same double's decimal form, which reads back to that double.
    return Number.isInteger(ns) ? { metric: rest.slice(0, at), ns, tags } : null;
  });
  const selectedPoint = $derived.by((): TimeSeriesRow | null => {
    const ref = pointRef;
    if (ref === null) return null;
    const sameTime = points.filter((p) => p.metric === ref.metric && p.timestampNs === ref.ns);
    const exact = sameTime.find((p) => tagsKey(p.tags) === ref.tags);
    // A link made before tags were in the name has none: it opens the first match.
    return exact ?? (ref.tags === "" ? sameTime[0] : undefined) ?? null;
  });

  const metricColumns: Column<MetricRow>[] = [
    { id: "name", label: "Metric", sortable: true, mono: true, value: (r) => r.name },
    { id: "actions", label: "Actions", width: "w-16" },
  ];
  const pointColumns: Column<TimeSeriesRow>[] = [
    { id: "metric", label: "Metric", sortable: true, mono: true, value: (r) => r.metric },
    { id: "timestamp", label: "Timestamp", sortable: true, value: (r) => r.timestampNs },
    { id: "value", label: "Value", sortable: true, numeric: true, mono: true, value: (r) => r.value },
    { id: "tags", label: "Tags", mono: true, value: (r) => formatTags(r.tags) },
  ];

  function metricSheet(metric: string): string {
    return `${METRIC_SHEET}${metric}`;
  }

  async function loadMetrics(): Promise<void> {
    const ts = timeSeries;
    if (ts === null) return;
    const gen = ++metricsGen;
    const query = prefix;
    loading = true;
    try {
      const resp = await ts.listMetrics({ prefix: query, limit: METRICS_LIMIT });
      if (gen !== metricsGen) return;
      metrics = resp?.metrics ? [...resp.metrics] : [];
      metricsQuery = query;
      metricsSource = ts;
      metricsFailed = false;
    } catch (err: unknown) {
      if (gen !== metricsGen) return;
      showToast("error", errMessage(err));
      // The old rows stay only for the database and query they answer.
      if (metricsSource !== ts || metricsQuery !== query) {
        metrics = [];
        metricsQuery = null;
      }
      metricsFailed = true;
    } finally {
      if (gen === metricsGen) loading = false;
    }
  }

  async function loadPoints(metric: string): Promise<void> {
    const ts = timeSeries;
    if (ts === null) return;
    const gen = ++pointsGen;
    // A preset's range moves with the clock and is still the same query.
    const query = presetMs !== null ? `last ${presetMs}` : `${rangeStartMs} to ${rangeEndMs}`;
    pointsLoading = true;
    try {
      const resp = await ts.query({ metric, startNs, endNs });
      if (gen !== pointsGen) return;
      points = (resp?.points ?? []).map((p) => ({
        metric: p.metric,
        timestampNs: p.timestampNs,
        value: p.value,
        tags: p.tags ?? [],
      }));
      pointsQuery = query;
      pointsSource = ts;
      pointsFailed = false;
    } catch (err: unknown) {
      if (gen !== pointsGen) return;
      showToast("error", errMessage(err));
      if (pointsSource !== ts || pointsQuery !== query) dropPoints();
      pointsFailed = true;
    } finally {
      if (gen === pointsGen) pointsLoading = false;
    }
  }

  function setRange(startMs: number, endMs: number): void {
    rangeStartMs = startMs;
    rangeEndMs = endMs;
    rangeStartInput = toDateTimeLocal(startMs);
    rangeEndInput = toDateTimeLocal(endMs);
  }

  function dropPoints(): void {
    points = [];
    pointsQuery = null;
    pointsFailed = false;
  }

  function setPreset(ms: number): void {
    presetMs = ms;
    if (selected !== null) void reloadPoints(selected);
  }

  /** Loads the metric's points again; a preset range moves to now first. */
  async function reloadPoints(metric: string): Promise<void> {
    if (presetMs !== null) {
      const now = Date.now();
      setRange(now - presetMs, now);
    }
    await loadPoints(metric);
  }

  function applyCustomRange(): void {
    const start = fromDateTimeLocal(rangeStartInput);
    const end = fromDateTimeLocal(rangeEndInput);
    if (Number.isNaN(start) || Number.isNaN(end)) {
      showToast("warning", "Enter both From and To.");
      return;
    }
    if (end < start) {
      showToast("warning", "To must not be before From.");
      return;
    }
    presetMs = null;
    setRange(start, end);
    if (selected !== null) void loadPoints(selected);
  }

  // Show a metric: the last hour of its points.
  function show(metric: string): void {
    selected = metric;
    dropPoints();
    presetMs = DEFAULT_PRESET_MS;
    void reloadPoints(metric);
  }

  function clearSelection(): void {
    selected = null;
    dropPoints();
    pointsGen++;
    pointsLoading = false;
  }

  // The route says which metric is shown: a metric or point sheet names
  // it, no sheet is the list, and the write sheet keeps what is shown.
  function followSheet(sheet: string): void {
    if (sheet === WRITE_SHEET) return;
    let metric: string | null = null;
    if (sheet.startsWith(METRIC_SHEET)) metric = sheet.slice(METRIC_SHEET.length);
    else if (sheet.startsWith(POINT_SHEET)) metric = pointRef?.metric ?? null;
    if (metric === null || metric === "") {
      if (selected !== null) clearSelection();
      return;
    }
    if (metric !== selected) show(metric);
  }

  async function refresh(): Promise<void> {
    await loadMetrics();
    if (selected !== null) await reloadPoints(selected);
  }

  async function written(metric: string): Promise<void> {
    if (selected !== null) openSheet(metricSheet(selected));
    else closeSheet();
    await loadMetrics();
    if (selected === metric) await reloadPoints(metric);
  }

  async function confirmDelete(): Promise<void> {
    const ts = timeSeries;
    if (deleteTarget === null || ts === null) return;
    const metric = deleteTarget;
    deleteTarget = null;
    loading = true;
    try {
      await ts.deleteSeries({ metric });
      showToast("success", `Deleted metric "${metric}"`);
      if (selected === metric) closeSheet();
      await loadMetrics();
    } catch (err: unknown) {
      showToast("error", errMessage(err));
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void client;
    untrack(() => void loadMetrics());
  });

  $effect(() => {
    const sheet = routerStore.sheet;
    untrack(() => followSheet(sheet));
  });
</script>

<div class="flex flex-col gap-6">
  <header class="flex flex-wrap items-start justify-between gap-4">
    <div>
      <h1 class="text-2xl font-semibold text-bone">Time series</h1>
      <p class="mt-1 text-sm text-lichen">
        {selected !== null ? `Browsing data points for "${selected}".` : "Browse, write and manage time series data."}
      </p>
    </div>
    <div class="flex items-center gap-2">
      {#if selected !== null}
        <Button variant="ghost" icon={ArrowLeft} onclick={closeSheet}>Back to metrics</Button>
      {/if}
      <Button icon={RefreshCw} busy={loading || pointsLoading} onclick={() => void refresh()}>Refresh</Button>
      <Button variant="primary" icon={Plus} disabled={timeSeries === null} onclick={() => openSheet(WRITE_SHEET)}>Write</Button>
    </div>
  </header>

  {#if timeSeries === null}
    <EmptyState icon={TrendingUp} title="No time series API" description="This connection's SDK has no time series client." />
  {:else if selected === null}
    <form
      class="flex flex-wrap items-end gap-3"
      onsubmit={(e) => {
        e.preventDefault();
        void loadMetrics();
      }}
    >
      <div class="w-full max-w-md">
        <Field label="Metric prefix">
          {#snippet control(a)}<TextInput {...a} mono placeholder="Filter by metric prefix" bind:value={prefix} />{/snippet}
        </Field>
      </div>
      <Button type="submit" busy={loading}>Search</Button>
      <span class="ml-auto text-sm text-lichen tabular-nums">{metrics.length} metrics</span>
    </form>
    {#if metrics.length >= METRICS_LIMIT}
      <p class="text-sm text-lichen" role="status">First {METRICS_LIMIT} metrics. Use the prefix to narrow the list.</p>
    {/if}
    {#if metricsFailed && metrics.length > 0}
      <p class="text-sm text-lichen" role="status">Could not refresh the metrics. This is the last list that loaded.</p>
    {/if}

    <Table
      caption="Metrics"
      columns={metricColumns}
      rows={metricRows}
      rowkey={(r) => r.name}
      pageSize={25}
      onrowclick={(r) => openSheet(metricSheet(r.name))}
      data-testid="ts-metrics"
    >
      {#snippet cell(r, col)}
        {#if col.id === "actions"}
          <IconButton
            icon={Trash2}
            size="sm"
            variant="danger"
            label="Delete metric {r.name}"
            onclick={(e: MouseEvent) => {
              e.stopPropagation();
              deleteTarget = r.name;
            }}
          />
        {:else}
          {r.name}
        {/if}
      {/snippet}
      {#snippet empty()}
        {#if metricsFailed}
          <EmptyState
            icon={TrendingUp}
            title="Could not load metrics"
            description="The server did not return the list, so it is not known which metrics exist."
            actionLabel="Retry"
            onaction={() => void loadMetrics()}
          />
        {:else}
          <EmptyState
            icon={TrendingUp}
            title="No metrics found"
            description="Write your first data point to get started."
            actionLabel="Write"
            onaction={() => openSheet(WRITE_SHEET)}
          />
        {/if}
      {/snippet}
    </Table>
  {:else}
    <section class="flex flex-wrap items-end gap-3 rounded-lg border border-pewter bg-felt p-4" aria-label="Time range">
      <div class="flex items-center gap-1" role="group" aria-label="Range presets">
        {#each PRESETS as preset (preset.label)}
          <Button
            size="sm"
            variant={presetMs === preset.ms ? "primary" : "ghost"}
            onclick={() => setPreset(preset.ms)}>{preset.label}</Button
          >
        {/each}
      </div>
      <form
        class="flex flex-wrap items-end gap-2"
        onsubmit={(e) => {
          e.preventDefault();
          applyCustomRange();
        }}
      >
        <Field label="From">
          {#snippet control(a)}<TextInput {...a} type="datetime-local" mono size="sm" bind:value={rangeStartInput} />{/snippet}
        </Field>
        <Field label="To">
          {#snippet control(a)}<TextInput {...a} type="datetime-local" mono size="sm" bind:value={rangeEndInput} />{/snippet}
        </Field>
        <Button type="submit" variant="primary" size="sm" busy={pointsLoading}>Query</Button>
      </form>
    </section>

    {#if pointsFailed && points.length > 0}
      <p class="text-sm text-lichen" role="status">Could not refresh the data points. These are the last ones that loaded.</p>
    {/if}
    {#if points.length > 0}
      <div class="flex flex-wrap items-center gap-3">
        <Toggle label="Chart" bind:checked={showChart} />
        {#if showChart}
          <div class="flex items-center gap-1" role="group" aria-label="Chart type">
            {#each CHART_TYPES as t (t.value)}
              <IconButton icon={t.icon} label={t.label} pressed={chartType === t.value} onclick={() => (chartType = t.value)} />
            {/each}
          </div>
        {/if}
        <span class="ml-auto text-sm text-lichen tabular-nums">{points.length} data points</span>
      </div>
      {#if showChart}
        <div class="rounded-lg border border-pewter bg-felt p-4">
          <TimeSeriesChart data={chartData} {chartType} loading={pointsLoading} label="{selected} over the time range" />
        </div>
      {/if}
    {/if}

    <Table
      caption="Data points"
      columns={pointColumns}
      rows={points}
      rowkey={pointName}
      pageSize={10}
      onrowclick={(r) => openSheet(`${POINT_SHEET}${pointName(r)}`)}
      data-testid="ts-points"
    >
      {#snippet cell(r, col)}
        {#if col.id === "timestamp"}
          {formatTimestamp(r.timestampNs / 1_000_000)}
        {:else if col.id === "metric"}
          {r.metric}
        {:else if col.id === "value"}
          {r.value}
        {:else}
          {formatTags(r.tags)}
        {/if}
      {/snippet}
      {#snippet empty()}
        {#if pointsFailed}
          <EmptyState
            icon={TrendingUp}
            title="Could not load data points"
            description="The server did not return the points of this time range."
            actionLabel="Retry"
            onaction={() => selected !== null && void reloadPoints(selected)}
          />
        {:else}
          <EmptyState icon={TrendingUp} title="No data points found" description="Nothing in this time range. Widen it or write a point." />
        {/if}
      {/snippet}
    </Table>

    {#key selected}
      <TimeSeriesAggregateSection {timeSeries} metric={selected} {startNs} {endNs} />
      <TimeSeriesRichQuerySection {timeSeries} metric={selected} {startNs} {endNs} />
      <TimeSeriesRetentionSection {timeSeries} metric={selected} />
    {/key}
  {/if}
</div>

{#if timeSeries !== null}
  <TimeSeriesWriteSheet
    open={routerStore.sheet === WRITE_SHEET}
    {timeSeries}
    onclose={() => (selected !== null ? openSheet(metricSheet(selected)) : closeSheet())}
    onwritten={(m) => void written(m)}
  />
{/if}

<Sheet
  open={pointRef !== null}
  title="Data point"
  onclose={() => (pointRef !== null ? openSheet(metricSheet(pointRef.metric)) : closeSheet())}
  data-testid="ts-point-sheet"
>
  {#if selectedPoint !== null}
    <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
      <dt class="text-lichen">Metric</dt>
      <dd class="font-mono text-bone">{selectedPoint.metric}</dd>
      <dt class="text-lichen">Value</dt>
      <dd class="font-mono text-bone tabular-nums">{selectedPoint.value}</dd>
      <dt class="text-lichen">Timestamp</dt>
      <dd class="text-bone">
        {formatTimestamp(selectedPoint.timestampNs / 1_000_000)}
        <span class="block font-mono text-xs text-lichen">{selectedPoint.timestampNs} ns</span>
      </dd>
      {#if selectedPoint.tags.length > 0}
        <dt class="text-lichen">Tags</dt>
        <dd>
          <ul class="flex flex-wrap gap-1">
            {#each selectedPoint.tags as tag, i (i)}
              <li class="rounded-sm border border-outline px-1.5 font-mono text-xs text-bone">{tag.key}={tag.value}</li>
            {/each}
          </ul>
        </dd>
      {/if}
    </dl>
  {:else if pointsLoading}
    <p class="text-sm text-lichen">Reading the point…</p>
  {:else if pointsFailed}
    <p class="text-sm text-lichen">The point could not be read.</p>
  {:else}
    <p class="text-sm text-lichen">This point is not in the selected time range.</p>
  {/if}
</Sheet>

<ConfirmDialog
  open={deleteTarget !== null}
  title="Delete metric"
  message={`Delete all data for "${deleteTarget ?? ""}"? This cannot be undone.`}
  confirmLabel="Delete"
  danger
  onconfirm={confirmDelete}
  oncancel={() => (deleteTarget = null)}
  data-testid="ts-delete-confirm"
/>
