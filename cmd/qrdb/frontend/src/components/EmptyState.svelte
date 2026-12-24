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
  // lucide-svelte icons are legacy Svelte 4 class components incompatible with
  // Svelte 5 Component<T> under exactOptionalPropertyTypes.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type IconProp = string | any | null;

  let {
    icon = null,
    title,
    description = "",
    actionLabel = "",
    onaction,
  }: {
    icon?: IconProp;
    title: string;
    description?: string;
    actionLabel?: string;
    onaction?: () => void;
  } = $props();

  let isComponent = $derived(icon !== null && typeof icon !== "string");
</script>

<div class="flex flex-col items-center justify-center py-12 text-center">
  {#if icon}
    {#if isComponent}
      {@const Icon = icon}
      <Icon class="text-base-content/30 mb-4 h-12 w-12" strokeWidth={1.5} />
    {:else}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        class="text-base-content/30 mb-4 h-12 w-12"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.5"
          d={icon as string}
        />
      </svg>
    {/if}
  {/if}
  <h3 class="text-base-content/70 text-lg font-medium">{title}</h3>
  {#if description}
    <p class="text-base-content/50 mt-1 max-w-sm text-sm">{description}</p>
  {/if}
  {#if actionLabel && onaction}
    <button class="btn btn-primary btn-sm mt-4" onclick={onaction}>
      {actionLabel}
    </button>
  {/if}
</div>
