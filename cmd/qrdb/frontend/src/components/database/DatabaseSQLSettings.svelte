<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  DatabaseSQLSettings.svelte
  ==========================
  The default concurrency mode of a database's SQL transactions.
-->
<script lang="ts">
  import type { Client, DatabaseInfo, SQLConcurrency } from "@qrdb/sdk";
  import { showToast } from "../../stores/toast.svelte.ts";
  import { Field, Select } from "../ui/index.ts";
  import type { Option } from "../ui/index.ts";
  import SettingsSection from "./SettingsSection.svelte";
  import { errorMessage, type Outcome } from "./settings-validation.ts";

  let {
    client,
    database,
    onUpdated,
  }: {
    client: Client;
    database: DatabaseInfo;
    onUpdated: (db: DatabaseInfo) => void;
  } = $props();

  const MODES: readonly Option[] = [
    { value: "", label: "Default (optimistic)" },
    { value: "optimistic", label: "Optimistic" },
    { value: "pessimistic", label: "Pessimistic" },
  ];

  let concurrency: string = $state("");
  let saving = $state(false);
  let outcome: Outcome = $state(null);

  // Plain marker: reload only when the database switches, not on each
  // snapshot a save returns.
  let loadedFor: string | null = null;
  $effect(() => {
    if (database.name !== loadedFor) {
      loadedFor = database.name;
      concurrency = database.sql?.concurrency ?? "";
      outcome = null;
    }
  });

  async function save(): Promise<void> {
    outcome = null;
    try {
      saving = true;
      const db = concurrency === ""
        ? await client.database.updateSQL(database.name)
        : await client.database.updateSQL(database.name, { concurrency: concurrency as SQLConcurrency });
      onUpdated(db);
      outcome = { kind: "success", message: "SQL settings saved." };
      showToast("success", "SQL settings saved");
    } catch (err: unknown) {
      const msg = errorMessage(err, "Failed to update SQL settings");
      outcome = { kind: "error", message: msg };
      showToast("error", msg);
    } finally {
      saving = false;
    }
  }
</script>

<SettingsSection
  testid="db-settings-sql"
  title="SQL settings"
  description="The default concurrency mode of SQL transactions on this database."
  saveLabel="Save SQL settings"
  {saving}
  {outcome}
  onsave={save}
>
  <div class="max-w-xs">
    <Field label="Concurrency">
      {#snippet control(a)}<Select {...a} size="sm" options={MODES} bind:value={concurrency} disabled={saving} />{/snippet}
    </Field>
  </div>
</SettingsSection>
