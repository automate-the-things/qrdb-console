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
  import type { Client, Role, DatabaseInfo } from "@qrdb/sdk";
  import { onMount } from "svelte";
  import { ChevronLeft } from "@lucide/svelte";
  import { showToast } from "$stores/toast.svelte.ts";
  import PermissionTreePicker from "../../components/admin/PermissionTreePicker.svelte";
  import { errorText } from "./tenantDefault.ts";

  let {
    client,
    roleId,
    onBack,
  }: {
    client: Client;
    roleId: string | null;
    onBack: () => void;
  } = $props();

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  let name: string = $state("");
  let selectedPermissions: string[] = $state([]);
  let databases: DatabaseInfo[] = $state([]);
  let selectedDatabaseScope: string[] = $state([]);
  let existingRole: Role | null = $state(null);
  let loading: boolean = $state(true);
  /** Why the record could not be loaded; the form is not shown then. */
  let loadError: string = $state("");
  /** Why the database list is missing; the form works without it. */
  let databasesNote: string = $state("");
  let saving: boolean = $state(false);
  let deleting: boolean = $state(false);
  let confirmDelete: boolean = $state(false);

  /** Whether we are creating a new role (vs editing an existing one). */
  let isCreate = $derived(roleId === null);

  /** Whether the role is built in: the server refuses every change to it. */
  let isBuiltIn = $derived((existingRole as Role | null)?.system === true);

  /** Page title derived from the operation mode. */
  let pageTitle = $derived(isCreate ? "Create Role" : "Edit Role");

  // ---------------------------------------------------------------------------
  // Data fetching
  // ---------------------------------------------------------------------------

  /**
   * Loads the existing role (if editing), then the database list. Only the
   * role is needed to edit; a refused list leaves a note.
   */
  async function loadData(): Promise<void> {
    if (roleId !== null) {
      try {
        const role: Role = await client.roles.get(roleId);
        existingRole = role;
        name = role.name;
        selectedPermissions = [...role.permissions];

        // Extract database scope from permissions
        const dbScope = new Set<string>();
        for (const perm of role.permissions) {
          const [kind, dbName] = perm.split(":");
          if (kind === "database" && dbName !== undefined) {
            dbScope.add(dbName);
          }
        }
        selectedDatabaseScope = [...dbScope];
      } catch (err: unknown) {
        loadError = `The role could not be loaded: ${errorText(err, "the server refused the request")}`;
        loading = false;
        return;
      }
    }
    try {
      databases = await client.database.list();
    } catch (err: unknown) {
      databasesNote = `The databases could not be listed: ${errorText(err, "the server refused the request")}`;
    }
    loading = false;
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  /** Creates or updates the role based on the current form state. */
  async function handleSave(): Promise<void> {
    if (name.trim() === "") {
      showToast("warning", "Role name is required");
      return;
    }

    try {
      saving = true;

      if (isCreate) {
        await client.roles.create({
          name: name.trim(),
          // No tenantId: the server creates in the caller's own tenant and
          // refuses any other.
          permissions: selectedPermissions,
        });
        showToast("success", `Role "${name}" created`);
      } else {
        await client.roles.update({
          id: roleId!,
          name: name.trim(),
          permissions: selectedPermissions,
        });
        showToast("success", `Role "${name}" updated`);
      }

      onBack();
    } catch (err: unknown) {
      const msg = errorText(err, "Failed to save role");
      showToast("error", msg);
    } finally {
      saving = false;
    }
  }

  /** Deletes the existing role after a second confirming click. */
  async function handleDelete(): Promise<void> {
    if (!confirmDelete) {
      confirmDelete = true;
      return;
    }
    try {
      deleting = true;
      await client.roles.delete(roleId!);
      showToast("success", `Role "${name}" deleted`);
      onBack();
    } catch (err: unknown) {
      const msg = errorText(err, "Failed to delete role");
      showToast("error", msg);
    } finally {
      deleting = false;
      confirmDelete = false;
    }
  }

  /** Handles permission changes from the PermissionTreePicker. */
  function handlePermissionChange(permissions: string[]): void {
    selectedPermissions = permissions;
  }

  /** Toggles a database name in the selected database scope list. */
  function toggleDatabaseScope(dbName: string): void {
    if (selectedDatabaseScope.includes(dbName)) {
      selectedDatabaseScope = selectedDatabaseScope.filter((n) => n !== dbName);
    } else {
      selectedDatabaseScope = [...selectedDatabaseScope, dbName];
    }
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  onMount(() => {
    void loadData();
  });
</script>

<div class="flex flex-col gap-6">
  <!-- Header with back button -->
  <div class="flex items-center gap-3">
    <button class="btn btn-ghost btn-sm" onclick={onBack}>
      <ChevronLeft class="h-4 w-4" />
      Back
    </button>
    <h2 class="text-lg font-semibold">{pageTitle}</h2>
    {#if isBuiltIn}
      <span class="badge badge-info">System Role</span>
    {/if}
  </div>

  {#if loading}
    <div class="flex justify-center py-12">
      <span class="loading loading-spinner loading-lg text-primary"></span>
    </div>
  {:else if loadError !== ""}
    <p role="alert" class="text-sm" data-testid="role-load-error">{loadError}</p>
  {:else}
    {#if isBuiltIn}
      <p class="text-sm" data-testid="role-builtin-note">
        Built-in roles cannot be changed. To grant other permissions, create a role.
      </p>
    {/if}

    <!-- Role form -->
    <div class="card bg-base-200 shadow">
      <div class="card-body">
        <h3 class="card-title text-base">Details</h3>

        <div class="form-control gap-5">
          <!-- Name -->
          <label class="form-control w-full max-w-md">
            <div class="label"><span class="label-text">Name</span></div>
            <input
              type="text"
              class="input input-bordered input-sm w-full"
              placeholder="Enter role name"
              bind:value={name}
              disabled={isBuiltIn}
            />
          </label>

          <!-- Tenant: a record is created in, and stays in, the caller's own -->
          <div class="form-control w-full max-w-md" data-testid="role-tenant">
            <div class="label"><span class="label-text">Tenant</span></div>
            <p class="text-sm">{existingRole?.tenantId ?? "Your tenant"}</p>
          </div>
        </div>

        <!-- Metadata (existing roles only) -->
        {#if existingRole !== null}
          <div class="divider text-xs">Metadata</div>
          <div class="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span class="text-base-content/60 font-semibold">Created</span>
              <p class="font-mono">{existingRole.createdAt}</p>
            </div>
            <div>
              <span class="text-base-content/60 font-semibold">Updated</span>
              <p class="font-mono">{existingRole.updatedAt}</p>
            </div>
          </div>
        {/if}
      </div>
    </div>

    <!-- Permission tree picker -->
    <div class="card bg-base-200 shadow">
      <div class="card-body">
        <h3 class="card-title text-base">Permissions</h3>
        <p class="text-base-content/70 text-sm">
          {isBuiltIn
            ? "The permissions this role grants."
            : "Select the permissions to assign to this role."}
        </p>
        <PermissionTreePicker
          {client}
          {selectedPermissions}
          onchange={handlePermissionChange}
          disabled={isBuiltIn}
        />
      </div>
    </div>

    <!-- Database scope -->
    {#if databasesNote !== ""}
      <p class="text-sm" data-testid="role-databases-note">{databasesNote}</p>
    {:else if databases.length > 0}
      <div class="card bg-base-200 shadow">
        <div class="card-body">
          <h3 class="card-title text-base">Database Scope</h3>
          <p class="text-base-content/70 text-sm">
            {isBuiltIn
              ? "The databases these permissions apply to."
              : "Select which databases these permissions apply to. Leave empty for all databases."}
          </p>
          <div class="flex flex-wrap gap-2 pt-2">
            {#each databases as db (db.name)}
              <label class={isBuiltIn ? "" : "cursor-pointer"}>
                <input
                  type="checkbox"
                  class="hidden"
                  checked={selectedDatabaseScope.includes(db.name)}
                  disabled={isBuiltIn}
                  onchange={() => toggleDatabaseScope(db.name)}
                />
                <span
                  class="badge badge-lg transition-colors"
                  class:badge-primary={selectedDatabaseScope.includes(db.name)}
                  class:badge-outline={!selectedDatabaseScope.includes(db.name)}
                >
                  {db.name}
                </span>
              </label>
            {/each}
          </div>
          {#if selectedDatabaseScope.length === 0}
            <p class="text-base-content/50 mt-1 text-xs italic">
              No scope selected — permissions apply to all databases.
            </p>
          {/if}
        </div>
      </div>
    {/if}

    <!-- Action buttons -->
    <div class="flex gap-2 pt-2">
      {#if !isBuiltIn}
        <button
          class="btn btn-primary btn-sm"
          onclick={() => void handleSave()}
          disabled={saving || name.trim() === ""}
        >
          {#if saving}
            <span class="loading loading-spinner loading-xs"></span>
          {/if}
          {isCreate ? "Create" : "Save"}
        </button>
      {/if}
      <button class="btn btn-ghost btn-sm" onclick={onBack}>
        Cancel
      </button>
      {#if existingRole !== null && !isBuiltIn}
        <button
          class="btn btn-error btn-sm ml-auto"
          data-testid="role-delete"
          disabled={deleting}
          onclick={() => void handleDelete()}
        >
          {confirmDelete ? "Confirm Delete" : "Delete"}
        </button>
      {/if}
    </div>
  {/if}
</div>
