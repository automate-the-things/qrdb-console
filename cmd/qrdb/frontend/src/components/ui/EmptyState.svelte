<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  EmptyState: says what to do first, with that action as a button.
-->
<script lang="ts">
  import Button from "./Button.svelte";
  import type { IconComponent } from "./types.ts";

  let {
    icon,
    title,
    description = "",
    actionLabel = "",
    actionIcon,
    onaction,
    "data-testid": testid,
  }: {
    icon?: IconComponent;
    title: string;
    description?: string;
    actionLabel?: string;
    actionIcon?: IconComponent;
    onaction?: () => void;
    "data-testid"?: string;
  } = $props();
</script>

<div
  class="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center"
  data-testid={testid}
>
  {#if icon}
    {@const Icon = icon}
    <Icon class="mb-2 size-8 text-lichen" strokeWidth={1.5} aria-hidden="true" />
  {/if}
  <h3 class="text-base font-medium text-bone">{title}</h3>
  {#if description}
    <p class="max-w-[60ch] text-sm text-lichen">{description}</p>
  {/if}
  {#if actionLabel && onaction}
    <Button variant="primary" class="mt-2" icon={actionIcon} onclick={onaction}
      >{actionLabel}</Button
    >
  {/if}
</div>
