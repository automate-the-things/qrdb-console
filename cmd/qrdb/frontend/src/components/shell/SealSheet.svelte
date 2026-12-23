<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  The seal sheet, opened from the signet: the active server's seal state in
  words, and the way to the Keys and seal page where it changes.
-->
<script lang="ts">
  import Sheet from "../ui/Sheet.svelte";
  import Button from "../ui/Button.svelte";
  import { sealStore } from "../../stores/seal.svelte.ts";

  let {
    open = $bindable(false),
    canManage,
    onclose,
    onmanage,
  }: {
    open?: boolean;
    /** Whether the caller may open the seal page. */
    canManage: boolean;
    onclose: () => void;
    onmanage: () => void;
  } = $props();

  const strategy = $derived.by((): string => {
    switch (sealStore.strategy) {
      case "passphrase":
        return "Passphrase";
      case "shamir":
        return "Shamir key shares";
      case "none":
        return "None: the data is not encrypted";
      default:
        return "Not initialised";
    }
  });

  const state = $derived.by((): string => {
    if (!sealStore.sealed) return "Unsealed: the data is readable.";
    if (sealStore.strategy === "shamir" && sealStore.sharesProvided > 0) {
      return `Unseal in progress: ${sealStore.sharesProvided} of ${sealStore.sharesRequired} shares received.`;
    }
    return "Sealed: nothing can be read until it is unsealed.";
  });
</script>

<Sheet bind:open title="Seal" description={state} {onclose} data-testid="seal-sheet">
  <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
    <dt class="text-lichen">Strategy</dt>
    <dd class="text-bone">{strategy}</dd>
    {#if sealStore.strategy === "shamir"}
      <dt class="text-lichen">Shares</dt>
      <dd class="tabular text-bone">
        {sealStore.sharesRequired} of {sealStore.sharesTotal} needed to unseal
      </dd>
    {/if}
  </dl>
  {#snippet footer()}
    {#if canManage}
      <Button variant="primary" onclick={onmanage} data-testid="seal-sheet-manage"
        >Open Keys and seal</Button
      >
    {/if}
  {/snippet}
</Sheet>
