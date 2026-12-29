<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  TenantHoldersSheet: the share holders of a tenant's Shamir barrier, holder
  enrolment, and rekey and revocation rounds on it. A quorum of the current
  holders completes a round from the CLI or the desktop app; their keys never
  enter this page.
-->
<script lang="ts">
  import type {
    Client,
    OfficerRegisterRequest,
    OfficerRegisterResponse,
    OfficerStatus,
    QuorumRound,
  } from "@qrdb/sdk";
  import { untrack } from "svelte";
  import { RefreshCw } from "@lucide/svelte";
  import { showToast } from "$stores/toast.svelte.ts";
  import { Button, Sheet, Table } from "../../../components/ui/index.ts";
  import type { Column } from "../../../components/ui/index.ts";
  import HolderRekeyPanel from "../../../components/HolderRekeyPanel.svelte";
  import HolderEnrolmentForms from "../../../components/wizard/HolderEnrolmentForms.svelte";
  import { errorText } from "../tenantDefault.ts";
  import QuorumSubmitAuthNote from "./QuorumSubmitAuthNote.svelte";

  let {
    client,
    tenantId,
    open,
    onclose,
  }: { client: Client; tenantId: string; open: boolean; onclose: () => void } = $props();

  const columns: Column<OfficerStatus>[] = [
    { id: "username", label: "Holder", mono: true },
    { id: "role", label: "Role" },
    { id: "shareIndex", label: "Share #", numeric: true },
    {
      id: "claim",
      label: "Claim",
      value: (h) => (h.claimedAt ? "Claimed" : h.sharePending ? "Pending" : "Not claimed"),
    },
  ];

  let holders = $state<OfficerStatus[]>([]);
  let loading = $state(false);
  /** Why the last holder read failed, or "". */
  let listError = $state("");
  let showEnrol = $state(false);
  let enrolRegistered = $state(0);
  /** Changes whenever the sheet opens, closes or moves to another tenant. */
  let opening = 0;
  const submitCommand = $derived(
    `qrdb tenant barrier-quorum submit --op rekey --tenant-id ${tenantId} --username <holder> --envelope <envelope-file> --key <key-file>`,
  );

  // Every opening (or a switch to another tenant) re-reads the holder list.
  $effect(() => {
    const id = tenantId;
    if (open && id !== "") {
      untrack(() => {
        holders = [];
        listError = "";
        showEnrol = false;
        enrolRegistered = 0;
        void fetchHolders(id);
      });
    }
    return () => {
      opening += 1;
    };
  });

  /** Whether the sheet is still open for the tenant a request was sent for. */
  function isShown(id: string): boolean {
    return open && tenantId === id;
  }

  /** Lists the tenant barrier's share holders. */
  async function fetchHolders(id: string): Promise<void> {
    if (!isShown(id)) return;
    loading = true;
    try {
      const list = await client.officers.listTenantOfficers(id);
      if (!isShown(id)) return;
      holders = list;
      listError = "";
    } catch (err: unknown) {
      if (isShown(id)) listError = errorText(err, "Failed to list the tenant's share holders");
    } finally {
      if (isShown(id)) loading = false;
    }
  }

  /**
   * Hands an opened round to the rekey panel that asked for it. Once the sheet
   * closed or moved to another tenant that panel is gone: the answer never
   * reaches a panel, and a toast says which tenant it is about.
   */
  async function forPanel(request: Promise<QuorumRound>): Promise<QuorumRound> {
    const id = tenantId;
    const asked = opening;
    try {
      const round = await request;
      if (asked === opening) return round;
      showToast(
        "info",
        `Tenant "${id}": a rekey round is open, ${round.required} holders must submit.`,
      );
    } catch (err: unknown) {
      if (asked === opening) throw err;
      showToast("error", `Tenant "${id}": ${errorText(err, "Failed to open the round")}`);
    }
    return new Promise<never>(() => undefined);
  }

  /** Registers one holder on the open tenant and reloads the holder list. */
  async function enrol(req: OfficerRegisterRequest): Promise<OfficerRegisterResponse> {
    const id = tenantId;
    const resp = await client.officers.registerTenantOfficer({ tenantId: id, ...req });
    void fetchHolders(id);
    return resp;
  }
</script>

<Sheet
  {open}
  title="Share Holders — {tenantId}"
  description="The holders of this tenant's Shamir barrier. Each holds one share of the unseal key and claims and submits from the qrdb CLI or the desktop app."
  {onclose}
  data-testid="tenant-holders-panel"
>
  <div class="flex flex-col gap-4">
    <div class="flex justify-end">
      <Button
        size="sm"
        variant="ghost"
        icon={RefreshCw}
        busy={loading}
        aria-label="Refresh share holders"
        onclick={() => void fetchHolders(tenantId)}>Refresh</Button
      >
    </div>

    {#if listError !== ""}
      <p
        role="alert"
        class="rounded-lg border border-wax p-3 text-sm text-bone"
        data-testid="tenant-holders-error"
      >
        The share holders could not be read: {listError}
      </p>
    {/if}
    {#if holders.length === 0}
      {#if loading}
        <p class="text-sm text-lichen" role="status">Loading share holders…</p>
      {:else if listError === ""}
        <p class="rounded-lg border border-pewter p-4 text-center text-sm text-lichen">
          No share holders enrolled.
        </p>
      {/if}
    {:else}
      <Table
        caption="Share holders of tenant {tenantId}"
        {columns}
        rows={holders}
        rowkey={(h) => h.username}
        data-testid="tenant-holders-table"
      />
    {/if}

    <section
      aria-label="Enrol a holder"
      class="flex flex-col gap-4 border-t border-pewter pt-4"
      data-testid="tenant-holder-enrol"
    >
      <div>
        <Button
          size="sm"
          aria-expanded={showEnrol}
          onclick={() => {
            showEnrol = !showEnrol;
            enrolRegistered = 0;
          }}
          data-testid="tenant-holder-enrol-toggle"
          >{showEnrol ? "Cancel enrolment" : "Enrol holder"}</Button
        >
      </div>
      {#if showEnrol}
        <HolderEnrolmentForms {client} count={1} bind:registeredCount={enrolRegistered} {enrol} />
      {/if}
    </section>

    <div class="flex flex-col gap-3 border-t border-pewter pt-4">
      {#key tenantId}
        <HolderRekeyPanel
          {submitCommand}
          onStartRekey={(r) =>
            forPanel(
              client.officers.startTenantRekey({
                tenantId,
                threshold: r.threshold,
                policy: r.policy,
              }),
            )}
          onRevoke={(r) =>
            forPanel(
              client.officers.revokeTenantOfficer({
                tenantId,
                username: r.username,
                ...(r.threshold > 0 ? { threshold: r.threshold } : {}),
              }),
            )}
        />
      {/key}
      <QuorumSubmitAuthNote />
    </div>
  </div>
</Sheet>
