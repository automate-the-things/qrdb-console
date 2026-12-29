<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  DatabaseCompactionSettings.svelte
  =================================
  A database's scheduled compaction: off, keep the last N revisions, or keep
  the history newer than a period. The policy is read from the server when
  the section opens: the database list does not carry it. Save is refused
  until it was read, so it never replaces a policy the user has not seen.
  A form opened while a save of the same database is under way waits for it.
-->
<script lang="ts" module>
  import type { Client } from "@qrdb/sdk";
  import { connManagerStore, profileServerKey } from "../../stores/connection-manager.svelte.ts";

  // The saves still under way, by client, server and database. They are kept
  // here because a save outlives its form: a tab that is left and opened again
  // is a new form, and must not offer the value the save is about to replace.
  // The server is part of the key because in web mode one client serves every
  // profile, and two servers may hold a database of one name. It is the server
  // and not the profile, because two profiles may be saved for one address.
  const pendingSaves = new WeakMap<Client, Map<string, Promise<void>>>();

  function saveKey(name: string): string {
    return JSON.stringify([profileServerKey(connManagerStore.activeProfileId), name]);
  }

  function trackSave(client: Client, key: string, save: Promise<unknown>): void {
    const saves = pendingSaves.get(client) ?? new Map<string, Promise<void>>();
    pendingSaves.set(client, saves);
    const settled = (): void => {
      saves.delete(key);
    };
    saves.set(key, save.then(settled, settled));
  }
</script>

<script lang="ts">
  import type { CompactionMode, DatabaseCompactionConfig, DatabaseInfo } from "@qrdb/sdk";
  import { untrack } from "svelte";
  import { showToast } from "../../stores/toast.svelte.ts";
  import { Button, Field, Select, TextInput } from "../ui/index.ts";
  import type { Option } from "../ui/index.ts";
  import SettingsSection from "./SettingsSection.svelte";
  import { durationSeconds, errorMessage, intOf, isIntAtLeast, type Outcome } from "./settings-validation.ts";

  let {
    client,
    database,
    onUpdated,
  }: {
    client: Client;
    database: DatabaseInfo;
    onUpdated: (db: DatabaseInfo) => void;
  } = $props();

  const MODES: readonly Option<CompactionMode>[] = [
    { value: "off", label: "Off" },
    { value: "revision", label: "Keep last N revisions" },
    { value: "period", label: "Keep history newer than" },
  ];

  let mode: string = $state("off");
  let revisions: string = $state("");
  let period: string = $state("");
  let saving = $state(false);
  let outcome: Outcome = $state(null);

  let reading = $state(true);
  // An earlier save of this database is under way; the read waits for it.
  let waiting = $state(false);
  // Why the policy could not be read; "" once a read succeeds.
  let readError = $state("");
  let locked = $derived(reading || readError !== "" || saving);

  // Numbers the reads: an answer that is not the latest read's is for a
  // database that is no longer open, or was overtaken by a Reload. A save
  // keeps the number it started under, and is dropped in the same way.
  let latestRead = 0;

  function fill(policy: DatabaseCompactionConfig | undefined): void {
    mode = policy?.mode ?? "off";
    const keep = policy?.retainRevisions;
    revisions = keep === undefined ? "" : String(keep);
    period = policy?.retainPeriod ?? "";
  }

  async function load(from: Client, name: string): Promise<void> {
    const read = ++latestRead;
    reading = true;
    readError = "";
    saving = false;
    outcome = null;
    fill(undefined);
    const pending = pendingSaves.get(from)?.get(saveKey(name));
    waiting = pending !== undefined;
    if (pending !== undefined) {
      await pending;
      if (read !== latestRead) return;
      waiting = false;
    }
    try {
      const db = await from.database.get(name);
      if (read !== latestRead) return;
      if (db.compactionUnavailable) {
        readError = "The current policy could not be read. Reload to try again.";
      } else {
        fill(db.compaction);
      }
    } catch (err: unknown) {
      if (read !== latestRead) return;
      readError = `The current policy could not be read: ${errorMessage(err, "the request failed")}`;
    }
    reading = false;
  }

  // Derived, so that a new object for the same database (a save, a list
  // refresh) does not read again and discard what the user is editing.
  let openClient = $derived(client);
  let openName = $derived(database.name);
  $effect(() => {
    const from = openClient;
    const name = openName;
    untrack(() => void load(from, name));
    return () => {
      latestRead++;
    };
  });

  let error = $derived.by((): string => {
    if (waiting) return "A save of this policy is still under way.";
    if (reading) return "Reading the current policy.";
    if (readError !== "") return readError;
    if (mode === "revision" && !isIntAtLeast(revisions, 1)) {
      return "Revisions to keep must be a whole number of at least 1.";
    }
    if (mode === "period") {
      const secs = durationSeconds(period.trim());
      if (secs === null) return 'Retention period must be a duration such as "24h" or "90m".';
      if (secs < 1) return "Retention period must be at least 1s.";
    }
    return "";
  });

  async function save(): Promise<void> {
    const name = database.name;
    const read = latestRead;
    outcome = null;
    let policy: DatabaseCompactionConfig | undefined;
    if (mode === "revision") {
      policy = { mode: "revision", retainRevisions: intOf(revisions) };
    } else if (mode === "period") {
      policy = { mode: "period", retainPeriod: period.trim() };
    }
    try {
      saving = true;
      const request = policy === undefined
        ? client.database.updateCompaction(name)
        : client.database.updateCompaction(name, policy);
      trackSave(client, saveKey(name), request);
      const db = await request;
      if (read !== latestRead) {
        // The form was left or shows another database: onUpdated would put
        // this one in the open one's place.
        showToast("success", `Compaction policy saved (database "${name}")`);
        return;
      }
      onUpdated(db);
      outcome = { kind: "success", message: "Compaction policy saved." };
      showToast("success", "Compaction policy saved");
    } catch (err: unknown) {
      const msg = errorMessage(err, "Failed to update compaction policy");
      if (read !== latestRead) {
        showToast("error", `${msg} (database "${name}")`);
        return;
      }
      outcome = { kind: "error", message: msg };
      showToast("error", msg);
    } finally {
      if (read === latestRead) saving = false;
    }
  }
</script>

<SettingsSection
  testid="db-settings-compaction"
  title="Scheduled compaction"
  description="Compact this database's revision history automatically, by revision count or by age."
  saveLabel="Save compaction policy"
  {error}
  {saving}
  {outcome}
  onsave={save}
>
  <div class="flex flex-wrap items-end gap-3">
    <div class="w-48">
      <Field label="Mode">
        {#snippet control(a)}<Select {...a} size="sm" options={MODES} bind:value={mode} disabled={locked} />{/snippet}
      </Field>
    </div>
    {#if mode === "revision"}
      <div class="w-40">
        <Field label="Revisions to keep">
          {#snippet control(a)}<TextInput {...a} size="sm" type="number" min="1" mono bind:value={revisions} disabled={locked} />{/snippet}
        </Field>
      </div>
    {:else if mode === "period"}
      <div class="w-40">
        <Field label="Retention period">
          {#snippet control(a)}<TextInput {...a} size="sm" mono placeholder="24h" bind:value={period} disabled={locked} />{/snippet}
        </Field>
      </div>
    {/if}
    <Button variant="ghost" size="sm" busy={reading} disabled={saving} onclick={() => void load(client, database.name)}>Reload</Button>
  </div>
</SettingsSection>
