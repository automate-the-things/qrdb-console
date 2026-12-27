<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  Transactions: build the conditions, the operations to run when they pass
  and the ones to run when one fails, then execute them atomically.
-->
<script lang="ts">
  import type {
    Client,
    Compare,
    CompareResult,
    CompareTarget,
    Op,
    OpType,
    TransactionRequest,
    TransactionResponse,
  } from "@qrdb/sdk";
  import { Plus, Trash2 } from "@lucide/svelte";
  import { Button, Field, IconButton, Select, StatusDot, Table, TextInput } from "../../components/ui/index.ts";
  import type { Column, Option } from "../../components/ui/index.ts";
  import { showToast } from "../../stores/toast.svelte.ts";

  let { client }: { client: Client } = $props();

  // SDK enums: CompareTarget 0 version, 1 create revision, 2 mod revision,
  // 3 value; CompareResult 0 equal, 1 greater, 2 less, 3 not equal;
  // OpType 0 put, 2 delete.
  const CT_VALUE = "3";
  const OP_PUT = "0";

  const TARGETS: Option[] = [
    { value: "0", label: "Version" },
    { value: "1", label: "Create revision" },
    { value: "2", label: "Mod revision" },
    { value: CT_VALUE, label: "Value" },
  ];
  const RESULTS: Option[] = [
    { value: "0", label: "Equals" },
    { value: "3", label: "Not equals" },
    { value: "1", label: "Greater than" },
    { value: "2", label: "Less than" },
  ];
  const OP_TYPES: Option[] = [
    { value: OP_PUT, label: "PUT" },
    { value: "2", label: "DELETE" },
  ];

  interface CompareRow {
    readonly id: number;
    key: string;
    target: string;
    result: string;
    targetValue: string;
  }

  interface OpRow {
    readonly id: number;
    type: string;
    key: string;
    value: string;
  }

  interface ResultRow {
    index: number;
    response: string;
  }

  let nextId = 0;
  let compares: CompareRow[] = $state([]);
  let successOps: OpRow[] = $state([]);
  let failureOps: OpRow[] = $state([]);
  let response = $state<TransactionResponse | null>(null);
  let loading = $state(false);

  const NUMBER_TEXT = "Enter a whole number, 0 or more.";
  const hasInvalidCompare = $derived(compares.some(invalidNumber));
  const resultRows: ResultRow[] = $derived(
    (response === null ? [] : response.responses).map((r, i) => ({ index: i + 1, response: JSON.stringify(r) })),
  );
  const resultColumns: Column<ResultRow>[] = [
    { id: "index", label: "#", sortable: true, numeric: true, width: "w-16", value: (r) => r.index },
    { id: "response", label: "Response", mono: true, value: (r) => r.response },
  ];

  /** A number property needs a whole number JavaScript holds exactly; a blank one would be sent as null. */
  function invalidNumber(c: CompareRow): boolean {
    if (c.target === CT_VALUE) return false;
    const text = c.targetValue.trim();
    return !/^\d+$/.test(text) || !Number.isSafeInteger(Number(text));
  }

  /** The text under an invalid number: a hint while the field is blank, an error for a wrong value. */
  function numberText(c: CompareRow): { hint: string; error: string } {
    if (!invalidNumber(c)) return { hint: "", error: "" };
    return c.targetValue.trim() === "" ? { hint: NUMBER_TEXT, error: "" } : { hint: "", error: NUMBER_TEXT };
  }

  function label(options: Option[], value: string): string {
    return options.find((o) => o.value === value)?.label.toLowerCase() ?? "unknown";
  }

  function describeCond(c: CompareRow): string {
    if (c.key === "") return "";
    return `Key "${c.key}" ${label(TARGETS, c.target)} ${label(RESULTS, c.result)} ${c.targetValue || "?"}`;
  }

  function newOp(): OpRow {
    return { id: nextId++, type: OP_PUT, key: "", value: "" };
  }

  function buildCompares(): Compare[] {
    return compares.map((c): Compare => {
      const base = { key: c.key, target: Number(c.target) as CompareTarget, result: Number(c.result) as CompareResult };
      const n = Number(c.targetValue.trim());
      switch (c.target) {
        case CT_VALUE:
          return { ...base, value: c.targetValue };
        case "0":
          return { ...base, version: n };
        case "1":
          return { ...base, createRevision: n };
        default:
          return { ...base, modRevision: n };
      }
    });
  }

  function buildOps(rows: OpRow[]): Op[] {
    return rows.map((o): Op => {
      const type = Number(o.type) as OpType;
      return o.type === OP_PUT ? { type, key: o.key, value: o.value } : { type, key: o.key };
    });
  }

  async function execute(): Promise<void> {
    if (compares.length === 0) {
      showToast("warning", "At least one compare is required.");
      return;
    }
    if (compares.some((c) => c.key.trim() === "")) {
      showToast("warning", "Every condition needs a key.");
      return;
    }
    if (successOps.length === 0 && failureOps.length === 0) {
      showToast("warning", "At least one success or failure operation is required.");
      return;
    }
    loading = true;
    response = null;
    try {
      const req: TransactionRequest = {
        compares: buildCompares(),
        successOps: buildOps(successOps),
        failureOps: buildOps(failureOps),
      };
      response = await client.transaction.execute(req);
      showToast(
        "success",
        response.succeeded ? "Transaction succeeded." : "Transaction condition failed; failure ops executed.",
      );
    } catch (err: unknown) {
      showToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      loading = false;
    }
  }

  function reset(): void {
    compares = [];
    successOps = [];
    failureOps = [];
    response = null;
  }
</script>

{#snippet opList(ops: OpRow[], kind: "success" | "failure", empty: string)}
  {#if ops.length === 0}
    <p class="mt-3 text-sm text-lichen">{empty}</p>
  {:else}
    <ul class="mt-3 flex flex-col gap-2">
      {#each ops as op (op.id)}
        <li class="flex flex-wrap items-end gap-3 rounded-md border border-pewter bg-basalt p-3">
          <div class="w-28">
            <Field label="Type">
              {#snippet control(a)}<Select {...a} size="sm" options={OP_TYPES} bind:value={op.type} />{/snippet}
            </Field>
          </div>
          <div class="w-full max-w-48">
            <Field label="Key">
              {#snippet control(a)}<TextInput {...a} size="sm" mono placeholder="Key" bind:value={op.key} />{/snippet}
            </Field>
          </div>
          {#if op.type === OP_PUT}
            <div class="w-full max-w-48">
              <Field label="Value">
                {#snippet control(a)}<TextInput {...a} size="sm" mono placeholder="Value" bind:value={op.value} />{/snippet}
              </Field>
            </div>
          {/if}
          <IconButton
            icon={Trash2}
            variant="danger"
            label="Remove {kind} operation"
            onclick={() => {
              if (kind === "success") successOps = successOps.filter((o) => o.id !== op.id);
              else failureOps = failureOps.filter((o) => o.id !== op.id);
            }}
          />
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

<div class="flex flex-col gap-6">
  <header class="flex flex-wrap items-start justify-between gap-4">
    <div>
      <h1 class="text-2xl font-semibold text-bone">Transactions</h1>
      <p class="mt-1 text-sm text-lichen">Run multi-key transactions with compare-and-swap semantics.</p>
    </div>
    <div class="flex items-center gap-3">
      <Button onclick={reset}>Reset</Button>
      <Button variant="primary" busy={loading} disabled={hasInvalidCompare} onclick={() => void execute()}>
        Execute transaction
      </Button>
    </div>
  </header>

  <section class="rounded-lg border border-pewter bg-felt p-4" aria-labelledby="txn-cond-h" data-testid="txn-conditions">
    <div class="flex items-start justify-between gap-4">
      <div>
        <h2 id="txn-cond-h" class="text-base font-semibold text-bone">Conditions</h2>
        <p class="text-sm text-lichen">Every condition must hold for the transaction to succeed.</p>
      </div>
      <Button
        size="sm"
        icon={Plus}
        onclick={() =>
          (compares = [...compares, { id: nextId++, key: "", target: "0", result: "0", targetValue: "" }])}
      >
        Add condition
      </Button>
    </div>
    {#if compares.length === 0}
      <p class="mt-3 text-sm text-lichen">No conditions defined. Add at least one condition.</p>
    {:else}
      <ul class="mt-3 flex flex-col gap-2">
        {#each compares as compare (compare.id)}
          <li class="rounded-md border border-pewter bg-basalt p-3">
            <div class="flex flex-wrap items-end gap-3">
              <div class="w-full max-w-40">
                <Field label="Key">
                  {#snippet control(a)}<TextInput {...a} size="sm" mono placeholder="Key" bind:value={compare.key} />{/snippet}
                </Field>
              </div>
              <div class="w-40">
                <Field label="Property">
                  {#snippet control(a)}<Select {...a} size="sm" options={TARGETS} bind:value={compare.target} />{/snippet}
                </Field>
              </div>
              <div class="w-36">
                <Field label="Comparison">
                  {#snippet control(a)}<Select {...a} size="sm" options={RESULTS} bind:value={compare.result} />{/snippet}
                </Field>
              </div>
              <div class="w-full max-w-40">
                <Field label="Expected value" {...numberText(compare)}>
                  {#snippet control(a)}
                    <TextInput {...a} size="sm" mono placeholder="Expected value" bind:value={compare.targetValue} />
                  {/snippet}
                </Field>
              </div>
              <IconButton
                icon={Trash2}
                variant="danger"
                label="Remove condition"
                onclick={() => (compares = compares.filter((c) => c.id !== compare.id))}
              />
            </div>
            {#if describeCond(compare)}
              <p class="mt-2 text-xs text-lichen">{describeCond(compare)}</p>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="rounded-lg border border-pewter bg-felt p-4" aria-labelledby="txn-pass-h" data-testid="txn-success">
    <div class="flex items-start justify-between gap-4">
      <div>
        <h2 id="txn-pass-h" class="text-base font-semibold text-bone">If conditions pass</h2>
        <p class="text-sm text-lichen">These run atomically when every condition holds.</p>
      </div>
      <Button size="sm" icon={Plus} onclick={() => (successOps = [...successOps, newOp()])}>Add op</Button>
    </div>
    {@render opList(successOps, "success", "No success operations defined.")}
  </section>

  <section class="rounded-lg border border-pewter bg-felt p-4" aria-labelledby="txn-fail-h" data-testid="txn-failure">
    <div class="flex items-start justify-between gap-4">
      <div>
        <h2 id="txn-fail-h" class="text-base font-semibold text-bone">If conditions fail</h2>
        <p class="text-sm text-lichen">Optional. These run when any condition does not hold.</p>
      </div>
      <Button size="sm" icon={Plus} onclick={() => (failureOps = [...failureOps, newOp()])}>Add op</Button>
    </div>
    {@render opList(failureOps, "failure", "No failure operations defined.")}
  </section>

  {#if response !== null}
    <section class="flex flex-col gap-3" aria-label="Transaction outcome">
      <p class="font-medium" data-testid="txn-outcome">
        <StatusDot tone={response.succeeded ? "ok" : "danger"} label={response.succeeded ? "Succeeded" : "Failed"} />
      </p>
      <Table
        caption="Transaction results"
        columns={resultColumns}
        rows={resultRows}
        rowkey={(r) => String(r.index)}
        pageSize={10}
      >
        {#snippet empty()}<p class="p-4 text-sm text-lichen">No response payloads returned.</p>{/snippet}
      </Table>
    </section>
  {/if}
</div>
