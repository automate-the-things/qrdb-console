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
  import { Button } from "../../ui/index.ts";
  import { onMount } from "svelte";
  import { isDesktop } from "@qrdb/sdk";
  import { dbWizardStore } from "$stores/database-wizard.svelte.ts";
  import type { DatabaseMode } from "$stores/database-wizard.svelte.ts";

  let { onNext, onBack }: { onNext: () => void; onBack: () => void } =
    $props();

  interface ModeOption {
    readonly id: DatabaseMode;
    readonly label: string;
    readonly description: string;
    readonly badge: string;
  }

  const allModes: readonly ModeOption[] = [
    {
      id: "embedded",
      label: "Embedded",
      description:
        "Store data locally using an embedded storage engine. Best for development, single-node deployments, or when running qrdbd on the same host.",
      badge: "Local",
    },
    {
      id: "remote",
      label: "Server",
      description:
        "Create the database on the connected qrdbd server. Best for production deployments with dedicated server infrastructure.",
      badge: "Network",
    },
  ] as const;

  // In web mode only the "remote" (server) option is available.
  const modes: readonly ModeOption[] = $derived(
    isDesktop() ? allModes : allModes.filter((m) => m.id !== "embedded"),
  );

  onMount(() => {
    // In web mode, "embedded" is never valid — force "remote" so downstream
    // steps and the creation phase never attempt desktop-only bindings.
    if (!isDesktop() && dbWizardStore.mode === "embedded") {
      selectMode("remote");
    }
  });

  function selectMode(mode: DatabaseMode): void {
    dbWizardStore.mode = mode;
    if (mode === "remote") {
      dbWizardStore.raftConfig = null;
      if (dbWizardStore.connectionConfig === null) {
        dbWizardStore.connectionConfig = {
          transport: "unix",
          address: "/var/run/qrdb.sock",
          caFile: "",
          certFile: "",
          keyFile: "",
        };
      }
    } else {
      dbWizardStore.connectionConfig = null;
      if (dbWizardStore.raftConfig === null) {
        dbWizardStore.raftConfig = {
          clusterMode: "none",
          replicaId: 1,
          raftAddress: "localhost:63001",
          peers: [],
          localNodeCount: 3,
          raftGroups: null,
        };
      }
    }
  }

  function handleNext(): void {
    onNext();
  }
</script>

<div class="flex flex-col items-center gap-6">
  <div class="text-center">
    <h2 class="text-2xl font-bold">Database Mode</h2>
    <p class="text-base-content/70 mt-2">
      Choose how this database will store and access data.
    </p>
  </div>

  <div class="grid w-full max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
    {#each modes as mode (mode.id)}
      <button
        type="button"
        class="card cursor-pointer border-2 p-6 text-left transition-colors
          {dbWizardStore.mode === mode.id
            ? 'border-primary bg-primary/5'
            : 'border-base-300 hover:border-primary/50'}"
        onclick={() => selectMode(mode.id)}
      >
        <div class="flex items-start gap-3">
          <input
            type="radio"
            name="db-mode"
            class="radio radio-primary mt-1"
            value={mode.id}
            checked={dbWizardStore.mode === mode.id}
            onchange={() => selectMode(mode.id)}
          />
          <div>
            <div class="flex items-center gap-2">
              <span class="text-lg font-semibold">{mode.label}</span>
              <span class="badge badge-sm badge-outline">{mode.badge}</span>
            </div>
            <p class="text-base-content/60 mt-2 text-sm">
              {mode.description}
            </p>
          </div>
        </div>
      </button>
    {/each}
  </div>

  <div class="flex w-full max-w-2xl justify-between">
    <Button variant="ghost" onclick={onBack}>Back</Button>
    <Button variant="primary" onclick={handleNext}>Next</Button>
  </div>
</div>
