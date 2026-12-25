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
  import type { Snippet } from "svelte";

  let {
    title,
    description = "",
    accentColor = "",
    actions,
  }: {
    title: string;
    description?: string;
    accentColor?: string;
    actions?: Snippet;
  } = $props();
</script>

<div class="mb-8 flex items-center justify-between">
  <div class={accentColor ? "border-l-[3px] pl-3" : ""} style={accentColor ? `border-color: ${accentColor}` : ""}>
    <h1 class="text-2xl font-semibold tracking-tight">{title}</h1>
    {#if description}
      <p class="text-base-content/60 mt-1 text-sm leading-relaxed">{description}</p>
    {/if}
  </div>
  {#if actions}
    <div class="flex items-center gap-2">
      {@render actions()}
    </div>
  {/if}
</div>
