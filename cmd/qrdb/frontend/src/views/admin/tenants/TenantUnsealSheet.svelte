<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  TenantUnsealSheet: unseals a tenant's own barrier. A passphrase barrier is
  unsealed here; a Shamir barrier opens through a quorum of its holders, who
  submit from the CLI or the desktop app with their own keys, so this sheet
  takes no share.
-->
<script lang="ts">
  import type { Client, TenantBarrierStatusResponse } from "@qrdb/sdk";
  import { untrack } from "svelte";
  import { RefreshCw, Unlock } from "@lucide/svelte";
  import { showToast } from "$stores/toast.svelte.ts";
  import { Button, Field, Sheet, TextInput } from "../../../components/ui/index.ts";
  import { errorText } from "../tenantDefault.ts";
  import QuorumSubmitAuthNote from "./QuorumSubmitAuthNote.svelte";
  import { quorumSubmitCommand } from "./tenant-sheets.ts";

  let {
    client,
    tenantId,
    open,
    onclose,
    onchanged,
  }: {
    client: Client;
    tenantId: string;
    open: boolean;
    onclose: () => void;
    onchanged: () => void;
  } = $props();

  let status = $state<TenantBarrierStatusResponse | null>(null);
  let statusLoading = $state(false);
  /** Why the last status read failed, or "": a retry keeps it until a read succeeds. */
  let statusError = $state("");
  let passphrase = $state("");
  let busy = $state(false);

  const submitCommand = $derived(quorumSubmitCommand("unseal", tenantId));

  // Every opening (or a switch to another tenant) re-reads the barrier status.
  $effect(() => {
    const id = tenantId;
    if (open && id !== "") {
      untrack(() => {
        status = null;
        statusError = "";
        passphrase = "";
        busy = false;
        void fetchStatus(id);
      });
    }
  });

  /** Whether the sheet is still open for the tenant a request was sent for. */
  function isShown(id: string): boolean {
    return open && tenantId === id;
  }

  /** Fetches the barrier status of the tenant being unsealed. */
  async function fetchStatus(id: string): Promise<void> {
    statusLoading = true;
    try {
      const s = await client.tenants.barrierStatus(id);
      if (isShown(id)) {
        status = s;
        statusError = "";
      }
    } catch (err: unknown) {
      if (isShown(id)) statusError = errorText(err, "Failed to fetch tenant barrier status");
    } finally {
      if (isShown(id)) statusLoading = false;
    }
  }

  /** Unseals a passphrase-held tenant barrier. */
  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const id = tenantId;
    const key = passphrase;
    if (key === "") {
      showToast("warning", "The passphrase is required.");
      return;
    }
    busy = true;
    try {
      await client.tenants.barrierUnseal({ tenantId: id, key });
      showToast("success", `Tenant "${id}" barrier unsealed.`);
      if (isShown(id)) {
        passphrase = "";
        onclose();
      }
      onchanged();
    } catch (err: unknown) {
      const reason = errorText(err, "Failed to unseal the tenant barrier");
      if (!isShown(id)) {
        showToast("error", `Tenant "${id}": ${reason}`);
        return;
      }
      showToast("error", reason);
      await fetchStatus(id);
    } finally {
      if (isShown(id)) busy = false;
    }
  }
</script>

{#snippet checkAgain()}
  <Button size="sm" icon={RefreshCw} busy={statusLoading} onclick={() => void fetchStatus(tenantId)}
    >Check again</Button
  >
{/snippet}

<Sheet
  {open}
  title="Unseal Barrier — {tenantId}"
  description="Open this tenant's own encryption barrier so its data can be read."
  {onclose}
  data-testid="tenant-unseal-sheet"
>
  {#if statusError !== ""}
    <div
      role="alert"
      class="mb-4 flex flex-col items-start gap-3 rounded-lg border border-wax p-3 text-sm text-bone"
      data-testid="tenant-unseal-status-error"
    >
      <p>The barrier status could not be read: {statusError}</p>
      {#if status === null}
        {@render checkAgain()}
      {/if}
    </div>
  {/if}
  {#if status === null}
    {#if statusLoading}
      <p class="text-sm text-lichen" role="status">Reading the barrier status…</p>
    {/if}
  {:else if !status.sealed}
    <p class="text-sm text-bone" data-testid="tenant-unseal-unsealed">
      This tenant's barrier is unsealed.
    </p>
  {:else if status.strategy === "shamir"}
    <!-- A Shamir barrier opens through a holder quorum; the holders' keys never enter this page. -->
    <div class="flex flex-col gap-3">
      <p class="text-sm text-bone" data-testid="tenant-unseal-quorum">
        This barrier is held by its share holders:
        {status.shamirThreshold ?? 0} of {status.shamirTotal ?? 0} must submit. Each holder submits from
        the qrdb CLI (<span class="font-mono">{submitCommand}</span>) or the desktop app.
      </p>
      <QuorumSubmitAuthNote />
      <div>
        {@render checkAgain()}
      </div>
    </div>
  {:else}
    <form
      id="tenant-unseal-form"
      novalidate
      class="flex flex-col gap-3"
      onsubmit={(e) => void submit(e)}
    >
      <Field id="tenant-unseal-passphrase" label="Unseal passphrase">
        {#snippet control(a)}
          <TextInput
            {...a}
            type="password"
            autocomplete="current-password"
            placeholder="Unseal passphrase"
            bind:value={passphrase}
            data-testid="tenant-unseal-passphrase"
          />
        {/snippet}
      </Field>
      <div>
        <Button
          variant="primary"
          type="submit"
          icon={Unlock}
          disabled={passphrase === ""}
          {busy}
          data-testid="tenant-unseal-submit">Unseal</Button
        >
      </div>
    </form>
  {/if}
</Sheet>
