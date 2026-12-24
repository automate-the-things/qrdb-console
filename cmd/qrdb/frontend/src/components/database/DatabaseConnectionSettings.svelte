<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  DatabaseConnectionSettings.svelte
  =================================
  The server a remote database connects to and the TLS files it presents.
-->
<script lang="ts">
  import type { Client, DatabaseConnectionConfig, DatabaseInfo } from "@qrdb/sdk";
  import { showToast } from "../../stores/toast.svelte.ts";
  import { Field, Select, TextInput } from "../ui/index.ts";
  import type { Option } from "../ui/index.ts";
  import SettingsSection from "./SettingsSection.svelte";
  import { errorMessage, isHostPort, isHttpUrl, type Outcome } from "./settings-validation.ts";

  let {
    client,
    database,
    onUpdated,
  }: {
    client: Client;
    database: DatabaseInfo;
    onUpdated: (db: DatabaseInfo) => void;
  } = $props();

  const TRANSPORTS: readonly Option[] = [
    { value: "grpc", label: "gRPC" },
    { value: "rest", label: "REST" },
    { value: "quic", label: "QUIC" },
    { value: "unix", label: "Unix socket" },
  ];

  let transport: string = $state("grpc");
  let address: string = $state("");
  let caFile: string = $state("");
  let certFile: string = $state("");
  let keyFile: string = $state("");
  let saving = $state(false);
  let outcome: Outcome = $state(null);

  let loadedFor: string | null = null;
  $effect(() => {
    if (database.name !== loadedFor) {
      loadedFor = database.name;
      const c = database.connection;
      transport = c?.transport || "grpc";
      address = c?.address ?? "";
      caFile = c?.caFile ?? "";
      certFile = c?.certFile ?? "";
      keyFile = c?.keyFile ?? "";
      outcome = null;
    }
  });

  let placeholder = $derived(
    transport === "unix" ? "/run/qrdb/qrdb.sock" : transport === "rest" ? "https://db.example.com" : "db.example.com:9090",
  );

  let error = $derived.by((): string => {
    const addr = address.trim();
    if (addr === "") return "Address is required.";
    if (transport === "rest") {
      if (!isHttpUrl(addr)) return "Address must be an http:// or https:// URL.";
    } else if (transport !== "unix" && !isHostPort(addr)) {
      return "Address must be host:port.";
    }
    if ((certFile.trim() === "") !== (keyFile.trim() === "")) {
      return "Client certificate and key files must be set together.";
    }
    return "";
  });

  async function save(): Promise<void> {
    outcome = null;
    const connection: DatabaseConnectionConfig = {
      transport,
      address: address.trim(),
      ...(caFile.trim() === "" ? {} : { caFile: caFile.trim() }),
      ...(certFile.trim() === "" ? {} : { certFile: certFile.trim() }),
      ...(keyFile.trim() === "" ? {} : { keyFile: keyFile.trim() }),
    };
    try {
      saving = true;
      onUpdated(await client.database.updateConnection(database.name, connection));
      outcome = { kind: "success", message: "Connection configuration saved." };
      showToast("success", "Connection configuration saved");
    } catch (err: unknown) {
      const msg = errorMessage(err, "Failed to update connection configuration");
      outcome = { kind: "error", message: msg };
      showToast("error", msg);
    } finally {
      saving = false;
    }
  }
</script>

<SettingsSection
  testid="db-settings-connection"
  title="Remote connection"
  description="The server this database connects to and the TLS files it presents."
  saveLabel="Save connection"
  {error}
  {saving}
  {outcome}
  onsave={save}
>
  <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
    <Field label="Transport">
      {#snippet control(a)}<Select {...a} size="sm" options={TRANSPORTS} bind:value={transport} disabled={saving} />{/snippet}
    </Field>
    <Field label="Address">
      {#snippet control(a)}<TextInput {...a} size="sm" mono {placeholder} bind:value={address} disabled={saving} />{/snippet}
    </Field>
    <Field label="CA file">
      {#snippet control(a)}<TextInput {...a} size="sm" mono bind:value={caFile} disabled={saving} />{/snippet}
    </Field>
    <Field label="Client certificate file">
      {#snippet control(a)}<TextInput {...a} size="sm" mono bind:value={certFile} disabled={saving} />{/snippet}
    </Field>
    <Field label="Client key file">
      {#snippet control(a)}<TextInput {...a} size="sm" mono bind:value={keyFile} disabled={saving} />{/snippet}
    </Field>
  </div>
</SettingsSection>
