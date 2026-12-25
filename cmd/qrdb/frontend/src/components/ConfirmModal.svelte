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
  import { AlertTriangle } from "@lucide/svelte";

  let {
    open = false,
    title = "Confirm",
    message = "Are you sure?",
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    variant = "error",
    onconfirm,
    oncancel,
  }: {
    open?: boolean;
    title?: string;
    message?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    variant?: "error" | "warning" | "primary";
    onconfirm?: () => void;
    oncancel?: () => void;
  } = $props();

  const btnVariants: Readonly<Record<string, string>> = {
    error: "btn-error",
    warning: "btn-warning",
    primary: "btn-primary",
  } as const;
</script>

{#if open}
<dialog class="modal modal-open">
  <div class="modal-box border border-base-content/6">
    <h3 class="text-base font-semibold">
      {#if variant === "error" || variant === "warning"}<AlertTriangle class="h-5 w-5 text-warning inline mr-2" />{/if}{title}
    </h3>
    <p class="py-4">{message}</p>
    <div class="modal-action">
      <button class="btn btn-ghost" onclick={oncancel}>{cancelLabel}</button>
      <button class="btn {btnVariants[variant] ?? 'btn-primary'}" onclick={onconfirm}>
        {confirmLabel}
      </button>
    </div>
  </div>
  <form method="dialog" class="modal-backdrop">
    <button onclick={oncancel}>close</button>
  </form>
</dialog>
{/if}
