<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  The upsert sheet (?sheet=vec-upsert): one vector into the selected
  namespace.
-->
<script lang="ts">
  import { Button, Field, Sheet, TextInput } from "../ui/index.ts";
  import { showToast } from "../../stores/toast.svelte.ts";
  import { errMessage, parseJsonObject, parseVectorStrict, vectorIdError, type VectorClient } from "./vector.ts";

  let {
    open,
    vector,
    namespace,
    onclose,
    onupserted,
  }: {
    open: boolean;
    vector: VectorClient;
    namespace: string;
    onclose: () => void;
    onupserted: () => void;
  } = $props();

  let id = $state("");
  let values = $state("");
  let metadata = $state("{}");
  let busy = $state(false);

  $effect(() => {
    if (!open) return;
    id = "";
    values = "";
    metadata = "{}";
  });

  async function upsert(): Promise<void> {
    const vectorId = id.trim();
    if (namespace.trim() === "" || vectorId === "" || values.trim() === "") {
      showToast("warning", "Namespace, vector ID, and values are required.");
      return;
    }
    const idError = vectorIdError(vectorId);
    if (idError !== null) {
      showToast("warning", `Vector ${idError}`);
      return;
    }
    const parsed = parseVectorStrict(values);
    if (parsed.value === null) {
      showToast("warning", parsed.error || "Values must be a comma-separated list of numbers.");
      return;
    }
    const md = metadata.trim() === "" ? {} : parseJsonObject(metadata, "Metadata");
    if (typeof md === "string") {
      showToast("warning", md);
      return;
    }
    busy = true;
    try {
      await vector.upsertVector({ namespace, id: vectorId, vector: parsed.value, metadata: md });
      showToast("success", `Vector "${vectorId}" upserted in namespace "${namespace}".`);
      onupserted();
    } catch (err: unknown) {
      showToast("error", errMessage(err));
    } finally {
      busy = false;
    }
  }
</script>

<Sheet {open} title="Upsert vector" description={`Insert or replace one vector in "${namespace}".`} {onclose} data-testid="vec-upsert-sheet">
  <form
    id="vec-upsert-form"
    class="flex flex-col gap-4"
    onsubmit={(e) => {
      e.preventDefault();
      void upsert();
    }}
  >
    <Field label="Vector ID" hint="A whole number from 1 to 9007199254740991.">
      {#snippet control(a)}<TextInput {...a} mono placeholder="1" bind:value={id} data-testid="vec-upsert-id" />{/snippet}
    </Field>
    <Field label="Values" hint="Comma-separated numbers, one per dimension.">
      {#snippet control(a)}
        <textarea
          {...a}
          rows="4"
          class="w-full rounded-sm border border-outline bg-basalt p-2 font-mono text-sm text-bone placeholder:text-lichen hover:border-lichen focus-visible:border-verdigris"
          placeholder="0.1, 0.5, -0.3, 0.8, ..."
          bind:value={values}
          data-testid="vec-upsert-values"
        ></textarea>
      {/snippet}
    </Field>
    <Field label="Metadata" hint="A JSON object.">
      {#snippet control(a)}
        <textarea
          {...a}
          rows="6"
          class="w-full rounded-sm border border-outline bg-basalt p-2 font-mono text-sm text-bone placeholder:text-lichen hover:border-lichen focus-visible:border-verdigris"
          placeholder={'{"label": "example"}'}
          bind:value={metadata}
          data-testid="vec-upsert-metadata"
        ></textarea>
      {/snippet}
    </Field>
  </form>
  {#snippet footer()}
    <Button onclick={onclose} disabled={busy}>Cancel</Button>
    <Button variant="primary" type="submit" form="vec-upsert-form" {busy}>Upsert</Button>
  {/snippet}
</Sheet>
