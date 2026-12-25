<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  ChoiceCards: a radio group of described options, one card per option, for
  the embedded wizard's mode, discovery and barrier steps.
-->
<script lang="ts" module>
  export interface Choice<V extends string> {
    readonly value: V;
    readonly label: string;
    readonly badge?: string;
    readonly description: string;
  }
</script>

<script lang="ts" generics="T extends string">
  let {
    label,
    options,
    value = $bindable(),
    columns = 2,
  }: {
    /** Names the group for assistive tech. */
    label: string;
    options: readonly Choice<T>[];
    value: T;
    columns?: 2 | 3;
  } = $props();
</script>

<div
  role="radiogroup"
  aria-label={label}
  class="grid grid-cols-1 gap-3 {columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}"
>
  {#each options as option (option.value)}
    {@const checked = value === option.value}
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      class="flex flex-col gap-1 rounded-md border p-4 text-left transition-colors duration-(--motion-state) focus-visible:border-verdigris {checked
        ? 'border-verdigris bg-verdigris/8'
        : 'border-pewter hover:border-lichen'}"
      onclick={() => (value = option.value)}
    >
      <span class="flex items-center gap-2 text-sm font-semibold text-bone">
        {option.label}
        {#if option.badge}
          <span class="rounded-sm border border-outline px-1.5 text-xs font-normal text-lichen">{option.badge}</span>
        {/if}
      </span>
      <span class="text-xs text-lichen">{option.description}</span>
    </button>
  {/each}
</div>
