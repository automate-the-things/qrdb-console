<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  StepDatabaseHolders.svelte
  ==========================
  A Shamir database's custody, after the create (docs/desktop-gui): enrol
  exactly N holders through the unified holder model, each from a CSR the
  holder generated, then initialize, which splits the database's key at the
  M-of-N it was created with and seals one envelope to each holder.

  This step administers holders and nothing else. Holders claim their
  envelopes, and later unseal, with their own keys in the qrdb CLI or the
  desktop app, whose bindings keep the keys in Go: no share, no envelope and
  no holder key enters this page, and it runs no cryptography.
-->
<script lang="ts">
  import type { Client, DatabaseShamirInitializeResponse, OfficerRegisterRequest } from "@qrdb/sdk";
  import { dbWizardStore } from "$stores/database-wizard.svelte.ts";
  import HolderEnrolmentForms from "../HolderEnrolmentForms.svelte";
  import { Button } from "../../ui/index.ts";

  let {
    client,
    onDone,
    onLeave,
  }: {
    client: Client;
    /** The custody is initialized; the wizard is finished. */
    onDone: () => void;
    /** The admin closes the wizard before initializing; the database stays sealed. */
    onLeave: () => void;
  } = $props();

  const database = dbWizardStore.name;
  const total = dbWizardStore.sealConfig.sharesTotal ?? 0;
  const required = dbWizardStore.sealConfig.sharesRequired ?? 0;

  let registered: number = $state(0);
  let initializing: boolean = $state(false);
  let error: string = $state("");
  let split = $state<DatabaseShamirInitializeResponse | null>(null);
  let confirmLeave: boolean = $state(false);

  /** Enrols one holder of this database's barrier. */
  function enrol(req: OfficerRegisterRequest) {
    return client.officers.registerDatabaseOfficer({ database, ...req });
  }

  async function initialize(): Promise<void> {
    initializing = true;
    error = "";
    try {
      split = await client.officers.initializeDatabaseShamir({ database });
    } catch (err: unknown) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      initializing = false;
    }
  }
</script>

<div class="flex flex-col items-center gap-6" data-testid="db-holders-step">
  <div class="text-center">
    <h2 class="text-2xl font-semibold text-bone">Share holders</h2>
    <p class="mt-2 text-lichen">
      <span class="font-mono font-semibold">{database}</span> is created and sealed. Enrol its
      {total} holders and initialize; then any {required} of them unseal it together.
    </p>
  </div>

  <div class="w-full max-w-2xl space-y-6">
    {#if split === null}
      <HolderEnrolmentForms {client} count={total} bind:registeredCount={registered} {enrol} />
      {#if error}
        <div role="alert" class="rounded-lg border border-wax/40 bg-wax/10 p-3 text-sm text-bone" data-testid="db-holders-error">
          <span>{error}</span>
        </div>
      {/if}
      {#if confirmLeave}
        <div role="alert" class="rounded-lg border border-brass/40 bg-brass/10 p-3 text-bone" data-testid="db-holders-leave-warning">
          <span class="text-sm">
            <span class="font-mono">{database}</span> stays sealed, and nothing it holds is usable,
            until all {total} holders are enrolled and its custody is initialized. You can finish
            later in the database's view, under Share Holders, or with
            <code>qrdb database barrier-officer register --database {database}</code>
            and <code>qrdb database barrier-init-shamir --database {database}</code>.
          </span>
        </div>
      {/if}
      <div class="flex justify-between">
        {#if confirmLeave}
          <Button variant="ghost" onclick={onLeave} data-testid="db-holders-leave-confirm">Close and finish later</Button>
        {:else}
          <Button variant="ghost" onclick={() => (confirmLeave = true)} data-testid="db-holders-leave">Finish later</Button>
        {/if}
        <Button
          variant="primary"
          busy={initializing}
          disabled={registered !== total}
          onclick={() => void initialize()}
          data-testid="db-holders-initialize"
        >
          Initialize
          {#if registered !== total}
            <span class="text-xs opacity-70">({registered}/{total})</span>
          {/if}
        </Button>
      </div>
    {:else}
      <div class="rounded-lg border border-verdigris/40 bg-verdigris/10 p-3 text-sm text-bone" data-testid="db-holders-initialized">
        <span>
          Custody initialized: {split.threshold}-of-{split.totalShares}, {split.shareCount}
          sealed envelopes waiting to be claimed.
        </span>
      </div>
      <div class="space-y-2 rounded-lg border border-pewter bg-felt p-4 text-sm text-bone" data-testid="db-holders-next">
        <p>
          Each holder claims their envelope once, on their own machine, with their own
          certificate key and the qrdb CLI (the desktop app's binary):
        </p>
        <pre class="font-mono text-xs whitespace-pre-wrap">qrdb database barrier-officer claim --database {database} --username &lt;holder&gt; --key &lt;holder.key&gt; --out &lt;holder.envelope&gt;</pre>
        <p>Then {split.threshold} of them unseal the database:</p>
        <pre class="font-mono text-xs whitespace-pre-wrap">qrdb database barrier-quorum submit --database {database} --op unseal --username &lt;holder&gt; --envelope &lt;holder.envelope&gt; --key &lt;holder.key&gt;</pre>
      </div>
      <div class="flex justify-end">
        <Button variant="primary" onclick={onDone} data-testid="db-holders-done">Finish</Button>
      </div>
    {/if}
  </div>
</div>
