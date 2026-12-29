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
  import { onDestroy, onMount } from "svelte";
  import type { Client } from "@qrdb/sdk";
  import { Button } from "../../ui/index.ts";
  import { dbWizardStore, takeBarrierPassphrase } from "$stores/database-wizard.svelte.ts";
  import { connManagerStore } from "$stores/connection-manager.svelte.ts";
  import { choiceRefusal, wizardCapabilities } from "./capability-request.ts";

  let {
    client,
    onComplete,
    onBack,
    onCancel,
  }: {
    client: Client;
    onComplete: () => void;
    /** Offered once the create has failed: returns to correct the request. */
    onBack: () => void;
    /** Offered once the create has failed: leaves the wizard. */
    onCancel: () => void;
  } = $props();

  interface CreatePhase {
    readonly label: string;
    readonly status: "pending" | "active" | "done" | "error";
  }

  let phases: CreatePhase[] = $state([]);
  let currentPhaseIndex: number = $state(-1);
  let progressPercent: number = $state(0);
  let errorMessage: string = $state("");

  /** False once the user has left this step. A create that finishes after that
   * must not complete the wizard: they are elsewhere, perhaps in a new wizard. */
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });

  let currentLabel = $derived(
    currentPhaseIndex >= 0 && currentPhaseIndex < phases.length
      ? phases[currentPhaseIndex]?.label ?? "Creating..."
      : errorMessage
        ? "Database creation failed"
        : "Preparing...",
  );

  function buildPhases(): CreatePhase[] {
    // The active server (embedded or external) is already established by
    // the connection manager — the wizard does NOT start a new server.
    // The list names only work the wizard waits for: the server sets up the
    // barrier within the create, and nothing is verified afterwards.
    return [
      { label: "Preparing request...", status: "pending" },
      { label: "Creating database...", status: "pending" },
      { label: "Complete", status: "pending" },
    ];
  }

  function advancePhase(index: number): void {
    console.debug(
      "[StepDatabaseCreating] advancePhase",
      index,
      phases[index]?.label,
    );
    currentPhaseIndex = index;
    if (phases[index] !== undefined) {
      phases[index] = { ...phases[index], status: "active" };
    }
    progressPercent = Math.round(((index + 1) / phases.length) * 100);
  }

  function completePhase(index: number): void {
    console.debug(
      "[StepDatabaseCreating] completePhase",
      index,
      phases[index]?.label,
    );
    if (phases[index] !== undefined) {
      phases[index] = { ...phases[index], status: "done" };
    }
  }

  function failPhase(index: number): void {
    console.debug(
      "[StepDatabaseCreating] failPhase",
      index,
      phases[index]?.label,
    );
    if (phases[index] !== undefined) {
      phases[index] = { ...phases[index], status: "error" };
    }
  }

  /**
   * Assembles the CreateDatabaseRequest from the wizard store state and
   * calls the SDK to create the database on the active server.
   */
  async function runCreate(): Promise<void> {
    console.debug("[StepDatabaseCreating] runCreate started", {
      name: dbWizardStore.name,
      engine: dbWizardStore.engine,
      mode: dbWizardStore.mode,
    });
    let phaseIdx = 0;

    // Phase 1: Prepare the request.
    advancePhase(phaseIdx);
    // Taken (and cleared from the store) before anything can fail, so the
    // passphrase outlives neither a successful nor a failed request. A Shamir
    // barrier has none: the database is created sealed and its holders'
    // custody, initialized in the holders step, provides its key. Whether the
    // server can build the barrier at all is its answer to this request; the
    // wizard withholds no mode itself.
    const barrierSecret = takeBarrierPassphrase();
    // The server the user pressed Create for, however long the answer takes.
    const server = client;
    // A chosen SQL protocol is sent only once the server's capabilities are
    // known. The answer can clear the choice, so it is read before the wait.
    if (dbWizardStore.sqlMySQL || dbWizardStore.sqlPostgreSQL) {
      const choice = {
        mysql: dbWizardStore.sqlMySQL,
        postgresql: dbWizardStore.sqlPostgreSQL,
        etcd: dbWizardStore.etcdEnabled,
      };
      const answer = await wizardCapabilities.answerOf(server.admin, connManagerStore.activeProfileId ?? "");
      // The user left while nothing was sent yet: nothing is created.
      if (!mounted) return;
      const refusal = choiceRefusal(choice, answer);
      if (refusal !== "") throw new Error(refusal);
    }
    const isRaftBackend = dbWizardStore.backend === "raft";
    // The engine is a UI choice only: a database serves every engine, and the
    // server's strict decoder refuses a field it does not define.
    const req = {
      name: dbWizardStore.name,
      backend: dbWizardStore.backend || "pebble",
      // The storage step offers a data directory in every mode; it is a path
      // on the server, and an explicit one gives the database a dedicated
      // store (which a per-database barrier requires).
      ...((dbWizardStore.backend === "file" || dbWizardStore.backend === "pebble") &&
      dbWizardStore.dataDir.trim() !== ""
        ? { dataDir: dbWizardStore.dataDir.trim() }
        : {}),
      // Replication factor, dedicated WAL and the raft block belong to a
      // raft-backend database only: the server refuses each of them on any
      // other backend (RaftOptionsRequireRaftBackendError), on a raft server
      // as on a standalone one.
      ...(isRaftBackend
        ? {
            replicas: Math.max(1, dbWizardStore.replicas || 1),
            ...(dbWizardStore.dedicatedWal ? { dedicatedWal: true } : {}),
          }
        : {}),
      ...(isRaftBackend && dbWizardStore.raftConfig !== null
        ? {
            raft: {
              clusterMode: dbWizardStore.raftConfig.clusterMode,
              replicaId: dbWizardStore.raftConfig.replicaId,
              raftAddress: dbWizardStore.raftConfig.raftAddress,
              peers: dbWizardStore.raftConfig.peers,
              localNodeCount: dbWizardStore.raftConfig.localNodeCount,
            },
          }
        : {}),
      ...(dbWizardStore.mode === "remote" && dbWizardStore.connectionConfig !== null
        ? {
            connection: {
              transport: dbWizardStore.connectionConfig.transport,
              address: dbWizardStore.connectionConfig.address,
              ...(dbWizardStore.connectionConfig.caFile ? { caFile: dbWizardStore.connectionConfig.caFile } : {}),
              ...(dbWizardStore.connectionConfig.certFile ? { certFile: dbWizardStore.connectionConfig.certFile } : {}),
              ...(dbWizardStore.connectionConfig.keyFile ? { keyFile: dbWizardStore.connectionConfig.keyFile } : {}),
            },
          }
        : {}),
      // The etcd listener rides in the create request (protocol.etcd, the
      // same camelCase keys on REST and the desktop binding); the server
      // records it with the database.
      ...(dbWizardStore.sqlMySQL || dbWizardStore.sqlPostgreSQL || dbWizardStore.etcdEnabled
        ? {
            protocol: {
              mysql: dbWizardStore.sqlMySQL,
              postgresql: dbWizardStore.sqlPostgreSQL,
              ...(dbWizardStore.etcdEnabled
                ? {
                    etcd: {
                      enabled: true,
                      listenAddr: dbWizardStore.etcdListenAddr.trim(),
                      ...(dbWizardStore.etcdAdvertiseUrls.length > 0
                        ? { advertiseClientUrls: [...dbWizardStore.etcdAdvertiseUrls] }
                        : {}),
                    },
                  }
                : {}),
            },
          }
        : {}),
      // The barrier is enabled at create: a passphrase barrier is initialised
      // with the passphrase collected in the barrier step, a Shamir barrier is
      // registered sealed at its M-of-N.
      ...(dbWizardStore.barrierEnabled
        ? {
            barrier: {
              enabled: true,
              mode: dbWizardStore.sealMode,
              ...(barrierSecret !== "" ? { secret: barrierSecret } : {}),
              ...(dbWizardStore.sealMode === "shamir"
                ? {
                    sharesRequired: dbWizardStore.sealConfig.sharesRequired,
                    sharesTotal: dbWizardStore.sealConfig.sharesTotal,
                  }
                : {}),
            },
          }
        : {}),
    };
    // Never log the request itself: it carries the barrier passphrase.
    console.debug("[StepDatabaseCreating] assembled request", {
      name: req.name,
      engine: dbWizardStore.engine,
      backend: req.backend,
      barrier: dbWizardStore.barrierEnabled ? dbWizardStore.sealMode : "none",
    });
    completePhase(phaseIdx);
    phaseIdx++;

    // Phase 2: Create the database via the SDK on the already-active server.
    advancePhase(phaseIdx);
    await server.database.create(req);
    console.debug("[StepDatabaseCreating] database created");
    if (!mounted) return;
    completePhase(phaseIdx);
    phaseIdx++;

    // Phase 3: Complete.
    advancePhase(phaseIdx);
    completePhase(phaseIdx);

    console.debug("[StepDatabaseCreating] creation complete");
    progressPercent = 100;
    onComplete();
  }

  onMount(() => {
    console.debug("[StepDatabaseCreating] onMount", {
      name: dbWizardStore.name,
      engine: dbWizardStore.engine,
    });
    phases = buildPhases();

    async function run(): Promise<void> {
      try {
        await runCreate();
      } catch (err: unknown) {
        console.error("[StepDatabaseCreating] creation failed", err);
        if (currentPhaseIndex >= 0) {
          failPhase(currentPhaseIndex);
        }
        // Wails errors arrive as strings, not Error instances, so anything
        // that is not an Error is shown as its string representation. The
        // message must never be blank: it is what ends the spinner and offers
        // Back and Cancel.
        const cause = err instanceof Error ? err.message : String(err ?? "");
        errorMessage = cause.trim() || "An unknown error occurred";
      }
    }

    run();
  });
</script>

<div class="flex flex-col items-center gap-8">
  <div class="text-center">
    <h2 class="text-2xl font-bold">Creating Database</h2>
    <p class="text-base-content/70 mt-2">
      Setting up
      <span class="font-mono font-semibold">{dbWizardStore.name}</span>...
    </p>
  </div>

  <div class="w-full max-w-md space-y-6">
    <!-- Progress bar -->
    <div class="w-full">
      <progress
        class="progress {errorMessage ? 'progress-error' : 'progress-primary'} w-full"
        value={progressPercent}
        max="100"
      ></progress>
      <div class="mt-2 flex justify-between text-sm">
        <span class="text-base-content/60">{currentLabel}</span>
        <span class="text-base-content/50">{progressPercent}%</span>
      </div>
    </div>

    <!-- Spinner (hidden on error) -->
    {#if !errorMessage}
      <div class="flex justify-center">
        <span class="loading loading-spinner loading-lg text-primary"></span>
      </div>
    {/if}

    <!-- Phase indicators -->
    <div class="space-y-2" data-testid="db-create-phases">
      {#each phases as phase (phase.label)}
        <div class="flex items-center gap-3">
          {#if phase.status === "done"}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-5 w-5 text-success"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M5 13l4 4L19 7"
              />
            </svg>
          {:else if phase.status === "active"}
            <span
              class="loading loading-spinner loading-sm text-primary"
            ></span>
          {:else if phase.status === "error"}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-5 w-5 text-error"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          {:else}
            <div
              class="h-5 w-5 rounded-full border-2 border-base-content/20"
            ></div>
          {/if}
          <span
            class="text-sm {phase.status === 'done' || phase.status === 'active'
              ? 'text-base-content'
              : phase.status === 'error'
                ? 'text-error'
                : 'text-base-content/40'}"
          >
            {phase.label}
          </span>
        </div>
      {/each}
    </div>

    <!-- Error message -->
    {#if errorMessage}
      <div role="alert" class="alert alert-error">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          class="h-6 w-6 shrink-0 stroke-current"
          fill="none"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <span>{errorMessage}</span>
      </div>
      <div class="flex justify-between">
        <Button variant="ghost" onclick={onCancel}>Cancel</Button>
        <Button variant="primary" onclick={onBack}>Back</Button>
      </div>
    {/if}
  </div>
</div>
