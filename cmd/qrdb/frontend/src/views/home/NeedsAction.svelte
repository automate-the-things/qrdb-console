<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  Home's "Needs your action" list: one row per thing a person must do,
  each a link to the page (and sheet) that does it.
-->
<script lang="ts">
  import { ChevronRight, CircleCheck } from "@lucide/svelte";
  import type { ActionItem } from "./homeData.ts";

  let {
    items,
    onopen,
  }: {
    items: readonly ActionItem[];
    onopen: (item: ActionItem) => void;
  } = $props();
</script>

<section
  aria-labelledby="needs-action-title"
  class="rounded-lg border border-pewter bg-felt"
  data-testid="needs-action"
>
  <h2 id="needs-action-title" class="border-b border-pewter px-4 py-3 text-base font-medium">
    Needs your action
  </h2>
  {#if items.length === 0}
    <p
      class="flex items-center gap-2 px-4 py-4 text-sm text-lichen"
      data-testid="needs-action-empty"
    >
      <CircleCheck class="h-4 w-4 text-verdigris" aria-hidden="true" />
      Nothing needs your action.
    </p>
  {:else}
    <ul class="divide-y divide-pewter">
      {#each items as item (item.id)}
        <li>
          <button
            type="button"
            class="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-basalt/40 focus-visible:outline-2 focus-visible:outline-verdigris"
            data-testid="needs-action-item"
            data-item={item.id}
            onclick={() => onopen(item)}
          >
            <span class="h-2 w-2 shrink-0 rounded-full bg-brass" aria-hidden="true"></span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-medium">{item.title}</span>
              <span class="block truncate text-xs text-lichen">{item.detail}</span>
            </span>
            <ChevronRight class="h-4 w-4 text-lichen" aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>
