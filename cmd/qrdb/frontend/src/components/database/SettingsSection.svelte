<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  SettingsSection.svelte
  ======================
  One section of a database's settings: a heading, what it sets, its fields,
  the first validation error, a save button and the outcome of the last
  save. With no onsave it is a read-only section (no form, no button).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button } from "../ui/index.ts";
  import type { Outcome } from "./settings-validation.ts";

  let {
    testid,
    title,
    description = "",
    error = "",
    saveLabel = "Save",
    saving = false,
    outcome = null,
    onsave,
    children,
  }: {
    testid: string;
    title: string;
    description?: string;
    error?: string;
    saveLabel?: string;
    saving?: boolean;
    outcome?: Outcome;
    onsave?: () => Promise<void>;
    children: Snippet;
  } = $props();

  const headingId = $props.id();

  function submit(e: SubmitEvent): void {
    e.preventDefault();
    if (error === "" && onsave !== undefined) void onsave();
  }
</script>

{#snippet body()}
  <h3 id={headingId} class="text-sm font-semibold text-bone">{title}</h3>
  {#if description}
    <p class="text-sm text-lichen">{description}</p>
  {/if}
  {@render children()}
  {#if error !== ""}
    <p class="text-xs text-wax-fg" data-testid="validation-error">{error}</p>
  {/if}
  {#if onsave !== undefined}
    <div>
      <Button type="submit" variant="primary" size="sm" busy={saving} disabled={saving || error !== ""}>{saveLabel}</Button>
    </div>
  {/if}
  {#if outcome !== null}
    <div
      class="rounded-lg border p-2 text-sm text-bone {outcome.kind === 'success'
        ? 'border-verdigris/40 bg-verdigris/10'
        : 'border-wax/40 bg-wax/10'}"
      role={outcome.kind === "success" ? "status" : "alert"}
      data-testid="outcome-{outcome.kind}"
    >
      {outcome.message}
    </div>
  {/if}
{/snippet}

{#if onsave !== undefined}
  <form class="space-y-3 rounded-lg border border-pewter bg-felt p-4" aria-labelledby={headingId} data-testid={testid} onsubmit={submit}>
    {@render body()}
  </form>
{:else}
  <section class="space-y-3 rounded-lg border border-pewter bg-felt p-4" aria-labelledby={headingId} data-testid={testid}>
    {@render body()}
  </section>
{/if}
