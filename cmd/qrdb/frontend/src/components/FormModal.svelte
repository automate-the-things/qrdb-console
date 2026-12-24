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
    open = false,
    title = "Create",
    submitLabel = "Create",
    loading = false,
    onsubmit,
    oncancel,
    body,
  }: {
    open?: boolean;
    title?: string;
    submitLabel?: string;
    loading?: boolean;
    onsubmit?: () => void;
    oncancel?: () => void;
    body?: Snippet;
  } = $props();
</script>

{#if open}
<dialog class="modal modal-open">
  <div class="modal-box border border-base-content/6">
    <h3 class="text-base font-semibold">{title}</h3>
    <div class="py-6">
      {#if body}
        {@render body()}
      {/if}
    </div>
    <div class="modal-action">
      <button
        type="button"
        class="btn btn-ghost"
        onclick={oncancel}
        disabled={loading}
      >
        Cancel
      </button>
      <button
        type="button"
        class="btn btn-primary"
        onclick={onsubmit}
        disabled={loading}
      >
        {#if loading}
          <span class="loading loading-spinner loading-sm"></span>
        {/if}
        {submitLabel}
      </button>
    </div>
  </div>
  <form method="dialog" class="modal-backdrop">
    <button onclick={oncancel}>close</button>
  </form>
</dialog>
{/if}
