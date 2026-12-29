<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  TenantBarrierInitSheet: initializes a tenant's own encryption barrier. The
  tenant admin chooses the strategy (none / passphrase / shamir). A Shamir
  barrier seals each share to an enrolled holder, who claims it from the CLI
  or the desktop app: no share is returned or shown here. Initializing cannot
  be undone, so it is confirmed first.
-->
<script lang="ts">
  import {
    DesktopOnlyError,
    type Client,
    type OfficerStatus,
    type SealMode,
    type TenantBarrierInitRequest,
    type TenantBarrierInitResponse,
  } from "@qrdb/sdk";
  import { untrack } from "svelte";
  import { RefreshCw, ShieldCheck } from "@lucide/svelte";
  import { showToast } from "$stores/toast.svelte.ts";
  import {
    Button,
    ConfirmDialog,
    Field,
    Sheet,
    Table,
    TextInput,
  } from "../../../components/ui/index.ts";
  import type { Column } from "../../../components/ui/index.ts";
  import { errorText } from "../tenantDefault.ts";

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

  const strategies: readonly { id: SealMode; label: string; description: string }[] = [
    {
      id: "none",
      label: "None",
      description:
        "No per-tenant encryption barrier; tenant data relies on the system barrier only.",
    },
    {
      id: "passphrase",
      label: "Passphrase",
      description: "Passphrase-derived per-tenant barrier root key. Required at unseal.",
    },
    {
      id: "shamir",
      label: "Shamir (M-of-N)",
      description: "Split the tenant barrier key into M-of-N shares; any M reconstruct it.",
    },
  ];

  const claimColumns: Column<OfficerStatus>[] = [
    { id: "username", label: "Officer", mono: true },
    { id: "shareIndex", label: "Share #", numeric: true, value: (o) => `#${o.shareIndex}` },
    { id: "claim", label: "Status", value: (o) => (o.claimedAt ? "Claimed" : "Pending") },
  ];

  /** The server refuses a Shamir threshold below this. */
  const MIN_THRESHOLD = 2;

  let strategy = $state<SealMode>("passphrase");
  let passphrase = $state("");
  let passphraseConfirm = $state("");
  let threshold = $state("3");
  let shares = $state("5");
  let busy = $state(false);
  let confirming = $state(false);
  // Shamir init result (share-free: only threshold + shareCount).
  let shamirResult = $state<TenantBarrierInitResponse | null>(null);
  let claims = $state<OfficerStatus[]>([]);
  let claimsLoading = $state(false);
  /** Why the last claim status read failed, or ""; stays until one succeeds. */
  let claimsError = $state("");
  /** The CLI command to run instead, once the server asked for a signature. */
  let cliCommand = $state("");

  const valid = $derived(
    strategy === "none"
      ? true
      : strategy === "passphrase"
        ? passphrase.length >= 8 && passphrase === passphraseConfirm
        : Number(threshold) >= MIN_THRESHOLD && Number(threshold) <= Number(shares),
  );

  // Every opening (or a switch to another tenant) starts from an empty form;
  // closing the sheet takes its confirm dialog with it.
  $effect(() => {
    if (open && tenantId !== "") {
      untrack(reset);
      return () => {
        confirming = false;
      };
    }
    return undefined;
  });

  /** Whether the sheet is still open for the tenant a request was sent for. */
  function isShown(id: string): boolean {
    return open && tenantId === id;
  }

  function reset(): void {
    strategy = "passphrase";
    passphrase = "";
    passphraseConfirm = "";
    threshold = "3";
    shares = "5";
    busy = false;
    confirming = false;
    shamirResult = null;
    claims = [];
    claimsLoading = false;
    claimsError = "";
    cliCommand = "";
  }

  /** The init command for a request; a passphrase is only ever a placeholder. */
  function initCommand(req: TenantBarrierInitRequest): string {
    const options: Partial<Record<SealMode, string>> = {
      passphrase: " --passphrase <passphrase>",
      shamir: ` --threshold ${req.threshold} --shares ${req.shares}`,
    };
    return `qrdb tenant barrier-init --id ${req.tenantId} --strategy ${strategy}${options[strategy] ?? ""} --cert-file <cert> --key-file <key>`;
  }

  /** Refreshes the holder claim status for the tenant barrier. */
  async function refreshClaims(): Promise<void> {
    const id = tenantId;
    claimsLoading = true;
    try {
      const list = await client.officers.listTenantOfficers(id);
      if (!isShown(id)) return;
      claims = list;
      claimsError = "";
    } catch (err: unknown) {
      if (isShown(id)) claimsError = errorText(err, "Failed to read the claim status");
    } finally {
      if (isShown(id)) claimsLoading = false;
    }
  }

  /** Checks the form, then asks for confirmation: initializing is irreversible. */
  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (busy) return;
    if (!valid) {
      if (strategy === "passphrase") {
        showToast(
          "error",
          passphrase.length < 8
            ? "Passphrase must be at least 8 characters."
            : "Passphrases do not match.",
        );
      } else {
        showToast("error", "Shares required must be at least 2 and not exceed total shares.");
      }
      return;
    }
    confirming = true;
  }

  async function initialize(): Promise<void> {
    const id = tenantId;
    const isShamir = strategy === "shamir";
    const req: TenantBarrierInitRequest = {
      tenantId: id,
      strategy,
      threshold: isShamir ? Number(threshold) : 0,
      shares: isShamir ? Number(shares) : 0,
      ...(strategy === "passphrase" ? { passphrase } : {}),
    };
    busy = true;
    cliCommand = "";
    try {
      const resp = await client.tenants.barrierInit(req);
      showToast(
        "success",
        `${isShamir ? "Shamir barrier" : "Barrier"} initialized for tenant "${id}".`,
      );
      if (!isShown(id)) {
        onchanged();
        return;
      }
      confirming = false;
      if (isShamir) {
        // Share bytes are never returned: show who has claimed theirs.
        shamirResult = resp;
        await refreshClaims();
        return;
      }
      onclose();
      onchanged();
    } catch (err: unknown) {
      if (!isShown(id)) {
        showToast("error", `Tenant "${id}": ${errorText(err, "Failed to initialize barrier")}`);
        return;
      }
      confirming = false;
      if (err instanceof DesktopOnlyError) {
        cliCommand = initCommand(req);
        passphrase = "";
        passphraseConfirm = "";
        return;
      }
      showToast("error", errorText(err, "Failed to initialize barrier"));
    } finally {
      if (isShown(id)) busy = false;
    }
  }

  function done(): void {
    onclose();
    onchanged();
  }
</script>

<Sheet
  {open}
  title="Initialize Barrier — {tenantId}"
  description="The tenant admin chooses how this tenant's own encryption barrier is protected."
  {onclose}
  data-testid="tenant-barrier-init-sheet"
>
  {#if shamirResult !== null}
    {@const r = shamirResult}
    <!-- No share is displayed: each holder claims its envelope with its own keys. -->
    <div class="flex flex-col gap-4" data-testid="tenant-shamir-result">
      <div class="flex items-center gap-3">
        <ShieldCheck class="size-6 text-verdigris" aria-hidden="true" />
        <h3 class="text-base font-semibold text-bone">Tenant Shamir Barrier Initialized</h3>
      </div>
      <p class="text-sm text-bone">
        A {r.threshold ?? 0}-of-{r.shareCount ?? r.totalShares ?? 0} Shamir scheme has been initialized.
        Each holder claims its sealed envelope over its own holder certificate from the qrdb CLI (<span
          class="font-mono">qrdb tenant barrier-officer claim --tenant-id {tenantId}</span
        >) or the desktop app. No share is shown here.
      </p>
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-semibold text-bone">Holder Claim Status</h3>
        <Button
          size="sm"
          variant="ghost"
          icon={RefreshCw}
          busy={claimsLoading}
          onclick={() => void refreshClaims()}>Refresh</Button
        >
      </div>
      {#if claimsError !== ""}
        <p
          role="alert"
          class="rounded-lg border border-wax p-3 text-sm text-bone"
          data-testid="tenant-claims-error"
        >
          The claim status could not be read: {claimsError}
          {#if claims.length > 0}
            <span class="block">The rows below are from an earlier read.</span>
          {/if}
        </p>
      {/if}
      {#if claims.length === 0}
        {#if claimsLoading}
          <p class="text-sm text-lichen">Loading...</p>
        {:else if claimsError === ""}
          <p class="text-sm text-lichen">No officers registered yet.</p>
        {/if}
      {:else}
        <Table
          caption="Holder claim status"
          columns={claimColumns}
          rows={claims}
          rowkey={(o) => o.username}
          data-testid="tenant-officer-claim-status-table"
        />
      {/if}
    </div>
  {:else}
    <form id="tenant-barrier-init-form" novalidate class="flex flex-col gap-4" onsubmit={submit}>
      <p class="text-sm text-lichen">
        A cryptographic barrier requires the daemon to have a storage volume pool configured.
      </p>
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-2 text-sm font-medium text-bone">Barrier strategy</legend>
        {#each strategies as s (s.id)}
          <label
            data-testid="barrier-strategy-{s.id}"
            class="flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors duration-(--motion-state) has-focus-visible:ring-2 has-focus-visible:ring-verdigris {strategy ===
            s.id
              ? 'border-verdigris bg-verdigris/8'
              : 'border-pewter hover:border-lichen'}"
          >
            <input
              type="radio"
              name="tenant-barrier-strategy"
              value={s.id}
              bind:group={strategy}
              onchange={() => (cliCommand = "")}
              class="mt-1 accent-(--verdigris)"
            />
            <span class="flex flex-col">
              <span class="text-sm font-medium text-bone">{s.label}</span>
              <span class="text-xs text-lichen">{s.description}</span>
            </span>
          </label>
        {/each}
      </fieldset>

      {#if strategy === "passphrase"}
        <Field id="barrier-passphrase" label="Passphrase" hint="Minimum 8 characters.">
          {#snippet control(a)}
            <TextInput
              {...a}
              type="password"
              autocomplete="new-password"
              placeholder="Enter a strong passphrase"
              bind:value={passphrase}
            />
          {/snippet}
        </Field>
        <Field id="barrier-passphrase-confirm" label="Confirm passphrase">
          {#snippet control(a)}
            <TextInput
              {...a}
              type="password"
              autocomplete="new-password"
              placeholder="Re-enter passphrase"
              bind:value={passphraseConfirm}
            />
          {/snippet}
        </Field>
      {:else if strategy === "shamir"}
        <p class="text-sm text-lichen">
          The tenant barrier key is split into N shares; any M reconstruct it. Security Officers
          claim their individual shares via the officer claim flow — no shares are returned at
          initialization. Ensure officers are registered before initializing.
        </p>
        <div class="grid grid-cols-2 gap-4">
          <Field id="barrier-threshold" label="Shares required (M)">
            {#snippet control(a)}
              <TextInput {...a} type="number" min={MIN_THRESHOLD} max="10" bind:value={threshold} />
            {/snippet}
          </Field>
          <Field id="barrier-shares" label="Total shares (N)">
            {#snippet control(a)}
              <TextInput {...a} type="number" min={MIN_THRESHOLD} max="10" bind:value={shares} />
            {/snippet}
          </Field>
        </div>
      {:else}
        <p class="text-sm text-brass" data-testid="barrier-strategy-none-note">
          No per-tenant barrier: this tenant's data relies on the system barrier only.
        </p>
      {/if}

      {#if cliCommand !== ""}
        <div
          role="alert"
          class="flex flex-col gap-2 rounded-lg border border-wax p-3 text-sm text-bone"
          data-testid="tenant-barrier-init-unsigned"
        >
          <p>
            This browser cannot initialize the barrier on a server with authentication on: the
            request must be signed. Nothing was initialized. Run this command with the tenant
            admin's certificate and key:
          </p>
          <code class="font-mono text-xs break-words" data-testid="tenant-barrier-init-command"
            >{cliCommand}</code
          >
          {#if strategy === "shamir"}
            <p>
              Name holders who are not yet registered with
              <span class="font-mono">--officers</span> or
              <span class="font-mono">--custodians</span>.
            </p>
          {/if}
        </div>
      {/if}
    </form>
  {/if}

  {#snippet footer()}
    <div class="flex w-full justify-end gap-2">
      {#if shamirResult !== null}
        <Button variant="primary" onclick={done} data-testid="tenant-shamir-done-btn">Done</Button>
      {:else}
        <Button variant="ghost" onclick={onclose}>Cancel</Button>
        <Button
          variant="primary"
          type="submit"
          form="tenant-barrier-init-form"
          disabled={!valid}
          {busy}
          data-testid="tenant-barrier-init-submit">Initialize Barrier</Button
        >
      {/if}
    </div>
  {/snippet}
</Sheet>

<ConfirmDialog
  bind:open={confirming}
  title="Initialize this barrier?"
  message="Initialize tenant {tenantId}'s encryption barrier with the {strategy} strategy. A barrier is initialized once; this cannot be undone."
  confirmLabel="Initialize"
  danger={false}
  {busy}
  onconfirm={initialize}
  data-testid="tenant-barrier-init-confirm"
/>
