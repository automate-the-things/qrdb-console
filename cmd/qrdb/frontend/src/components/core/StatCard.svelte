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
  import { TrendingUp, TrendingDown } from "@lucide/svelte";

  type TrendDirection = "up" | "down" | "neutral";

  let {
    label,
    value,
    unit = "",
    icon = undefined,
    accentColor = "",
    trend = undefined,
    trendValue = "",
  }: {
    label: string;
    value: string | number;
    unit?: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    icon?: any;
    accentColor?: string;
    trend?: TrendDirection | undefined;
    trendValue?: string;
  } = $props();

  const accentStyle = $derived(
    accentColor ? `border-left: 3px solid ${accentColor}` : ""
  );
</script>

<div class="surface-panel rounded-lg p-4" style={accentStyle}>
  <div class="flex items-start gap-3">
    {#if icon}
      {@const IconComponent = icon}
      <div class="text-base-content/40 mt-0.5 shrink-0">
        <IconComponent class="h-5 w-5" />
      </div>
    {/if}

    <div class="flex flex-col gap-1">
      <span class="text-base-content/50 text-xs font-medium uppercase tracking-wider">
        {label}
      </span>

      <div class="flex items-baseline gap-1.5">
        <span class="font-mono text-2xl font-semibold">{value}</span>
        {#if unit}
          <span class="text-base-content/50 text-sm">{unit}</span>
        {/if}
      </div>

      {#if trend && trendValue}
        {@const trendClass = trend === "up" ? "text-success" : trend === "down" ? "text-error" : "text-base-content/50"}
        <div class="mt-0.5 flex items-center gap-1 text-xs font-medium {trendClass}">

          {#if trend === "up"}
            <TrendingUp class="h-3.5 w-3.5" />
          {:else if trend === "down"}
            <TrendingDown class="h-3.5 w-3.5" />
          {/if}
          <span>{trendValue}</span>
        </div>
      {/if}
    </div>
  </div>
</div>
