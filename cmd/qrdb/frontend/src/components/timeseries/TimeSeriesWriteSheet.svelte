<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  The write sheet (?sheet=ts-write): one data point, or a batch of
  "timestamp,value[,k=v;k=v]" lines for one metric.
-->
<script lang="ts">
  import type { TSDataPoint } from "@qrdb/sdk";
  import { Button, Field, SegmentedControl, Sheet, TextInput } from "../ui/index.ts";
  import { showToast } from "../../stores/toast.svelte.ts";
  import { errMessage, parseBatch, parseTags, parseTimestampNs, parseValue, sentence, type TimeSeriesClient } from "./ts.ts";

  let {
    open,
    timeSeries,
    onclose,
    onwritten,
  }: {
    open: boolean;
    timeSeries: TimeSeriesClient;
    onclose: () => void;
    onwritten: (metric: string) => void;
  } = $props();

  const MODES = [
    { value: "single", label: "Single" },
    { value: "batch", label: "Batch" },
  ];

  let mode = $state("single");
  let metric = $state("");
  let value = $state("");
  let timestamp = $state("");
  let tags = $state("");
  let batch = $state("");
  let busy = $state(false);

  // A fresh form each time the sheet opens.
  $effect(() => {
    if (!open) return;
    mode = "single";
    metric = "";
    value = "";
    timestamp = "";
    tags = "";
    batch = "";
  });

  async function writeOne(): Promise<void> {
    const name = metric.trim();
    if (name === "" || value.trim() === "") {
      showToast("warning", "Metric and value are required.");
      return;
    }
    const val = parseValue(value);
    if (typeof val === "string") {
      showToast("warning", sentence(val));
      return;
    }
    const ts = timestamp.trim() === "" ? Date.now() * 1_000_000 : parseTimestampNs(timestamp);
    if (typeof ts === "string") {
      showToast("warning", sentence(ts));
      return;
    }
    const parsed = parseTags(tags);
    if (typeof parsed === "string") {
      showToast("warning", sentence(parsed));
      return;
    }
    const point: TSDataPoint = { metric: name, value: val, timestampNs: ts, ...(parsed.length > 0 ? { tags: parsed } : {}) };
    busy = true;
    try {
      await timeSeries.writePoint(point);
      showToast("success", `Data point written for "${name}".`);
      onwritten(name);
    } catch (err: unknown) {
      showToast("error", errMessage(err));
    } finally {
      busy = false;
    }
  }

  async function writeBatch(): Promise<void> {
    const name = metric.trim();
    if (name === "") {
      showToast("warning", "Metric is required.");
      return;
    }
    const parsed = parseBatch(name, batch);
    if (typeof parsed === "string") {
      showToast("warning", parsed);
      return;
    }
    busy = true;
    try {
      await timeSeries.writeBatch(parsed);
      showToast("success", `${parsed.length} data points written for "${metric}".`);
      onwritten(name);
    } catch (err: unknown) {
      showToast("error", errMessage(err));
    } finally {
      busy = false;
    }
  }
</script>

<Sheet {open} title="Write data point" description="Write one point, or a batch of points for one metric." {onclose} data-testid="ts-write-sheet">
  <form
    id="ts-write-form"
    class="flex flex-col gap-4"
    onsubmit={(e) => {
      e.preventDefault();
      void (mode === "batch" ? writeBatch() : writeOne());
    }}
  >
    <SegmentedControl label="Write mode" options={MODES} bind:value={mode} data-testid="ts-write-mode" />
    <!-- The required checks are the toasts on write, not the browser's. -->
    <Field label="Metric">
      {#snippet control(a)}<TextInput {...a} mono placeholder="cpu.usage" bind:value={metric} />{/snippet}
    </Field>
    {#if mode === "single"}
      <Field label="Value">
        {#snippet control(a)}<TextInput {...a} mono placeholder="42.5" bind:value />{/snippet}
      </Field>
      <Field label="Timestamp (ns)" hint="Unix nanoseconds. Empty uses the current time.">
        {#snippet control(a)}<TextInput {...a} mono placeholder="Leave empty for now" bind:value={timestamp} />{/snippet}
      </Field>
      <Field label="Tags" hint="Comma-separated key=value pairs.">
        {#snippet control(a)}<TextInput {...a} mono placeholder="host=node1,region=us-east" bind:value={tags} />{/snippet}
      </Field>
    {:else}
      <Field label="Points" hint="One point per line: timestamp_ns,value[,k=v;k=v].">
        {#snippet control(a)}
          <textarea
            {...a}
            rows="8"
            class="w-full rounded-sm border border-outline bg-basalt p-2 font-mono text-sm text-bone placeholder:text-lichen hover:border-lichen focus-visible:border-verdigris"
            placeholder={"1700000000000000000,42.5,host=node1;region=us\n1700000060000000000,43"}
            bind:value={batch}
            data-testid="ts-write-batch"
          ></textarea>
        {/snippet}
      </Field>
    {/if}
  </form>
  {#snippet footer()}
    <Button onclick={onclose} disabled={busy}>Cancel</Button>
    <Button variant="primary" type="submit" form="ts-write-form" {busy}>Write</Button>
  {/snippet}
</Sheet>
