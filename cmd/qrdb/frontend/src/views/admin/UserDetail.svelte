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
  import type {
    Client,
    User,
    CertBinding,
    Role,
    DatabaseInfo,
  } from "@qrdb/sdk";
  import { onMount } from "svelte";
  import { ChevronLeft } from "@lucide/svelte";
  import { showToast } from "$stores/toast.svelte.ts";
  import { ConfirmDialog } from "../../components/ui/index.ts";
  import { databaseAccess, type DatabaseAccess } from "./databaseAccess.ts";
  import { errorText } from "./tenantDefault.ts";

  let {
    client,
    userId,
    onBack,
  }: {
    client: Client;
    userId: string | null;
    onBack: () => void;
  } = $props();

  /** Upper bound on the pages of roles read at once, so a faulty server cannot spin. */
  const MAX_ROLE_PAGES = 100;

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  let username: string = $state("");
  let email: string = $state("");
  let displayName: string = $state("");
  let selectedRoleIds: string[] = $state([]);
  let existingUser: User | null = $state(null);
  let availableRoles: Role[] = $state([]);
  let databases: DatabaseInfo[] = $state([]);
  let loading: boolean = $state(true);
  /** Why the record could not be loaded; the form is not shown then. */
  let loadError: string = $state("");
  /** Why a side list is missing; the form works without it. */
  let rolesNote: string = $state("");
  /** The page of roles to read next, when the list is incomplete. */
  let nextRolePage: number = $state(1);
  let loadingMoreRoles: boolean = $state(false);
  let databasesNote: string = $state("");
  /** Set on a field whose stored value was cleared; an update cannot do that. */
  let emailError: string = $state("");
  let nameError: string = $state("");
  let saving: boolean = $state(false);
  let busy: boolean = $state(false);
  let confirmDelete: boolean = $state(false);
  /** The user's certificate bindings as the server lists them. */
  let certBindings: readonly CertBinding[] = $derived.by(
    () => (existingUser as User | null)?.certBindings ?? [],
  );
  let bindingThumbprint: string = $state("");
  let bindingExpiry: string = $state("");

  /** Whether we are creating a new user (vs editing an existing one). */
  let isCreate = $derived(userId === null);

  /** Page title derived from the operation mode. */
  let pageTitle = $derived(isCreate ? "Create User" : "Edit User");

  /**
   * The databases the selected roles reach. Unknown when the roles in force
   * are not all in the list, or when their permissions do not say.
   */
  let access: DatabaseAccess = $derived.by(() => {
    if (rolesNote !== "") return { known: false, reason: rolesNote };
    if (((existingUser as User | null)?.roleBindings ?? []).length > 0) {
      return { known: false, reason: "This user also holds roles bound to a tenant." };
    }
    const byId = new Map(availableRoles.map((r) => [r.id, r]));
    const selected = selectedRoleIds.map((id) => byId.get(id));
    if (!selected.every((r) => r !== undefined)) {
      return { known: false, reason: "A role of this user is not in the list of roles." };
    }
    return databaseAccess(selected, databases);
  });

  // ---------------------------------------------------------------------------
  // Data fetching
  // ---------------------------------------------------------------------------

  /**
   * Loads the existing user (if editing), then the role and database lists.
   * Only the user is needed to edit; a refused list leaves a note.
   */
  async function loadData(): Promise<void> {
    if (userId !== null) {
      try {
        const user: User = await client.users.get(userId);
        existingUser = user;
        username = user.username;
        email = user.email ?? "";
        displayName = user.name ?? "";
        selectedRoleIds = [...user.roleIds];
      } catch (err: unknown) {
        loadError = `The user could not be loaded: ${errorText(err, "the server refused the request")}`;
        loading = false;
        return;
      }
    }
    await Promise.all([loadRoles(), loadDatabases()]);
    loading = false;
  }

  /**
   * Lists the roles of the caller's tenant for the role selector, page by
   * page from nextRolePage on. A refused page, or a list longer than one read
   * may take, leaves a note and keeps the roles listed so far; calling again
   * goes on from the page where this read stopped.
   */
  async function loadRoles(): Promise<void> {
    // By id: a role that moves between pages while they are read is kept once.
    const byId = new Map(availableRoles.map((r) => [r.id, r]));
    const end = nextRolePage + MAX_ROLE_PAGES;
    let note = "";
    try {
      for (let more = true; more; ) {
        const { roles, hasMore } = await client.roles.list({ page: nextRolePage });
        for (const role of roles) byId.set(role.id, role);
        more = hasMore;
        if (more) nextRolePage++;
        if (more && (roles.length === 0 || nextRolePage === end)) {
          note = `The list of roles is incomplete: the server has more than the ${byId.size} listed.`;
          break;
        }
      }
    } catch (err: unknown) {
      const what = byId.size === 0 ? "The roles" : "Some roles";
      note = `${what} could not be listed: ${errorText(err, "the server refused the request")}`;
    }
    rolesNote = note;
    availableRoles = [...byId.values()];
  }

  /** Reads the rest of an incomplete role list. */
  async function loadMoreRoles(): Promise<void> {
    loadingMoreRoles = true;
    await loadRoles();
    loadingMoreRoles = false;
  }

  /** Lists the databases for the access summary. */
  async function loadDatabases(): Promise<void> {
    try {
      databases = await client.database.list();
    } catch (err: unknown) {
      databasesNote = `The databases could not be listed: ${errorText(err, "the server refused the request")}`;
    }
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  /**
   * Marks each field whose stored value was cleared, and says whether none
   * was. An update reads a blank value as "unchanged", so sending it would
   * report a success and keep the old value.
   */
  function checkCleared(user: User | null): boolean {
    const cannotClear = "The server cannot clear this. Enter a value.";
    emailError = user?.email && email.trim() === "" ? cannotClear : "";
    nameError = user?.name && displayName.trim() === "" ? cannotClear : "";
    return emailError === "" && nameError === "";
  }

  /** Creates or updates the user based on the current form state. */
  async function handleSave(): Promise<void> {
    if (username.trim() === "") {
      showToast("warning", "Username is required");
      return;
    }
    if (!checkCleared(existingUser)) return;

    try {
      saving = true;

      const trimmedEmail = email.trim();
      const trimmedName = displayName.trim();
      if (isCreate) {
        await client.users.create({
          username: username.trim(),
          // The daemon requires an email login key unless the user is
          // explicitly created without one; a blank field means "none".
          ...(trimmedEmail !== "" ? { email: trimmedEmail } : { withoutEmailLoginKey: true }),
          ...(trimmedName !== "" ? { name: trimmedName } : {}),
          // No tenantId: the server creates in the caller's own tenant and
          // refuses any other.
          roleIds: selectedRoleIds,
        });
        showToast("success", `User "${username}" created`);
      } else {
        await client.users.update({
          id: userId!,
          username: username.trim(),
          ...(trimmedEmail !== "" ? { email: trimmedEmail } : {}),
          ...(trimmedName !== "" ? { name: trimmedName } : {}),
          // No roleIds: an existing user's roles change only through
          // roles.assign / roles.unassign (toggleRole), so a Save racing an
          // in-flight toggle cannot resend the stale set and undo it.
        });
        showToast("success", `User "${username}" updated`);
      }

      onBack();
    } catch (err: unknown) {
      const msg = errorText(err, "Failed to save user");
      showToast("error", msg);
    } finally {
      saving = false;
    }
  }

  /** Set while any role assign / unassign request of this user is running. */
  let roleChangePending = $state(false);

  /**
   * Toggles a role ID in the selected roles set. For an existing user the
   * change is applied at once through roles.assign / roles.unassign. While
   * any role change is in flight every role toggle waits for it: all role
   * checkboxes are disabled and a toggle that still arrives is ignored and
   * its box put back. The server replaces the user's whole role set on each
   * change, so two concurrent changes (even to different roles) could undo
   * each other; one at a time keeps them ordered. selectedRoleIds stays the
   * authoritative state and changes only once the server accepts the
   * change. On a refusal the checkbox is put back to that state, undoing
   * the browser's own toggle.
   */
  async function toggleRole(roleId: string, box?: HTMLInputElement): Promise<void> {
    const revert = (): void => {
      if (box !== undefined) box.checked = selectedRoleIds.includes(roleId);
    };
    if (roleChangePending) {
      revert();
      return;
    }
    const assigned = selectedRoleIds.includes(roleId);
    if (!isCreate) {
      roleChangePending = true;
      try {
        if (assigned) {
          await client.roles.unassign(userId!, roleId);
          showToast("success", "Role unassigned");
        } else {
          await client.roles.assign(userId!, roleId);
          showToast("success", "Role assigned");
        }
      } catch (err: unknown) {
        roleChangePending = false;
        revert();
        showToast("error", errorText(err, "Failed to change role"));
        return;
      }
      roleChangePending = false;
    }
    if (assigned) {
      selectedRoleIds = selectedRoleIds.filter((id) => id !== roleId);
    } else {
      selectedRoleIds = [...selectedRoleIds, roleId];
    }
  }

  /**
   * The lifecycle states the backend moves to active (EnableUser) and to
   * disabled (DisableUser), mirroring the transition graph in
   * pkg/user/lifecycle.go. Deleting is terminal and offers neither.
   */
  const ENABLEABLE = new Set(["pending", "suspended", "locked", "disabled"]);
  const DISABLEABLE = new Set(["pending", "active", "suspended", "locked"]);

  function canEnable(lifecycle: string): boolean {
    return ENABLEABLE.has(lifecycle);
  }

  function canDisable(lifecycle: string): boolean {
    return DISABLEABLE.has(lifecycle);
  }

  /** Enables or disables the existing user. */
  async function handleSetEnabled(enable: boolean): Promise<void> {
    try {
      busy = true;
      if (enable) {
        await client.users.enable(userId!);
      } else {
        await client.users.disable(userId!);
      }
      existingUser = await client.users.get(userId!);
      showToast("success", `User "${username}" ${enable ? "enabled" : "disabled"}`);
    } catch (err: unknown) {
      const msg = errorText(err, "Failed to change user state");
      showToast("error", msg);
    } finally {
      busy = false;
    }
  }

  /** Suspend confirmation: suspending ends the user's access until unsuspended. */
  let confirmSuspendOpen: boolean = $state(false);

  /** Activate a pending account: pending → active, the user can sign in. */
  async function handleActivate(): Promise<void> {
    try {
      busy = true;
      existingUser = await client.users.activatePending(userId!);
      showToast("success", `User "${username}" activated: the account is active and can sign in`);
    } catch (err: unknown) {
      showToast(
        "error",
        `Could not activate "${username}": ${errorText(err, "the server refused the request")}. Only a pending account can be activated; reload the user to see its current state.`,
      );
    } finally {
      busy = false;
    }
  }

  /** Suspend (active → suspended) or unsuspend (suspended → active). */
  async function handleSuspend(suspend: boolean): Promise<void> {
    try {
      busy = true;
      if (suspend) {
        await client.users.suspend(userId!);
      } else {
        await client.users.unsuspend(userId!);
      }
      existingUser = await client.users.get(userId!);
      showToast(
        "success",
        suspend
          ? `User "${username}" suspended: sign-in is refused until the user is unsuspended`
          : `User "${username}" unsuspended: the account is active again`,
      );
    } catch (err: unknown) {
      const cause = errorText(err, "the server refused the request");
      showToast(
        "error",
        suspend
          ? `Could not suspend "${username}": ${cause}. Only an active account can be suspended; reload the user to see its current state.`
          : `Could not unsuspend "${username}": ${cause}. Only a suspended account can be unsuspended; reload the user to see its current state.`,
      );
    } finally {
      busy = false;
      confirmSuspendOpen = false;
    }
  }

  /** Deletes the existing user after a second confirming click. */
  async function handleDelete(): Promise<void> {
    if (!confirmDelete) {
      confirmDelete = true;
      return;
    }
    try {
      busy = true;
      await client.users.delete(userId!);
      showToast("success", `User "${username}" deleted`);
      onBack();
    } catch (err: unknown) {
      const msg = errorText(err, "Failed to delete user");
      showToast("error", msg);
    } finally {
      busy = false;
      confirmDelete = false;
    }
  }

  /** Returns the current local time in datetime-local form (YYYY-MM-DDTHH:mm). */
  function localDateTimeNow(): string {
    const now = new Date();
    const pad = (n: number): string => String(n).padStart(2, "0");
    return (
      `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
      `T${pad(now.getHours())}:${pad(now.getMinutes())}`
    );
  }

  /** Binds a certificate thumbprint to the existing user. */
  async function handleAddBinding(): Promise<void> {
    const thumbprint = bindingThumbprint.trim();
    if (thumbprint === "") return;
    // The server treats notAfterUnix <= 0 as "never expires": send a value
    // only for a finite future time, and none only for an empty field.
    let notAfterUnix: number | undefined;
    if (bindingExpiry !== "") {
      const ms = new Date(bindingExpiry).getTime();
      if (!Number.isFinite(ms) || ms <= Date.now()) {
        showToast("error", "Expiry must be a future date");
        return;
      }
      notAfterUnix = Math.floor(ms / 1000);
    }
    try {
      busy = true;
      existingUser = await client.users.addCertBinding(userId!, thumbprint, notAfterUnix);
      bindingThumbprint = "";
      bindingExpiry = "";
      showToast("success", "Certificate binding added");
    } catch (err: unknown) {
      const msg = errorText(err, "Failed to add certificate binding");
      showToast("error", msg);
    } finally {
      busy = false;
    }
  }

  /** Removes a certificate thumbprint binding from the existing user. */
  async function handleRemoveBinding(thumbprint: string): Promise<void> {
    const tp = thumbprint.trim();
    if (tp === "") return;
    try {
      busy = true;
      existingUser = await client.users.removeCertBinding(userId!, tp);
      if (bindingThumbprint.trim() === tp) bindingThumbprint = "";
      showToast("success", "Certificate binding removed");
    } catch (err: unknown) {
      const msg = errorText(err, "Failed to remove certificate binding");
      showToast("error", msg);
    } finally {
      busy = false;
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
    {#if existingUser !== null && existingUser.system}
      <span class="badge badge-info">System User</span>
    {/if}
  </div>

  {#if loading}
    <div class="flex justify-center py-12">
      <span class="loading loading-spinner loading-lg text-primary"></span>
    </div>
  {:else if loadError !== ""}
    <p role="alert" class="text-sm" data-testid="user-load-error">{loadError}</p>
  {:else}
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <!-- User form -->
      <div class="card bg-base-200 shadow">
        <div class="card-body">
          <h3 class="card-title text-base">Details</h3>

          <div class="form-control gap-5">
            <!-- Username -->
            <label class="form-control w-full">
              <div class="label"><span class="label-text">Username</span></div>
              <input
                type="text"
                class="input input-bordered input-sm w-full"
                placeholder="Enter username"
                bind:value={username}
                disabled={existingUser !== null && existingUser.system}
              />
            </label>

            <!-- Email -->
            <div>
              <label class="form-control w-full">
                <div class="label"><span class="label-text">Email</span></div>
                <input
                  type="email"
                  class="input input-bordered input-sm w-full"
                  placeholder="user@example.com"
                  data-testid="user-email"
                  bind:value={email}
                  oninput={() => (emailError = "")}
                  aria-invalid={emailError !== ""}
                  aria-describedby={emailError !== "" ? "user-email-error" : undefined}
                  disabled={existingUser !== null && existingUser.system}
                />
              </label>
              {#if emailError !== ""}
                <p
                  id="user-email-error"
                  role="alert"
                  class="text-error pt-1 text-xs"
                  data-testid="user-email-error"
                >
                  {emailError}
                </p>
              {/if}
            </div>

            <!-- Display name -->
            <div>
              <label class="form-control w-full">
                <div class="label"><span class="label-text">Display Name</span></div>
                <input
                  type="text"
                  class="input input-bordered input-sm w-full"
                  placeholder="Optional display name"
                  data-testid="user-name"
                  bind:value={displayName}
                  oninput={() => (nameError = "")}
                  aria-invalid={nameError !== ""}
                  aria-describedby={nameError !== "" ? "user-name-error" : undefined}
                  disabled={existingUser !== null && existingUser.system}
                />
              </label>
              {#if nameError !== ""}
                <p
                  id="user-name-error"
                  role="alert"
                  class="text-error pt-1 text-xs"
                  data-testid="user-name-error"
                >
                  {nameError}
                </p>
              {/if}
            </div>

            <!-- Tenant: a record is created in, and stays in, the caller's own -->
            <div class="form-control w-full" data-testid="user-tenant">
              <div class="label"><span class="label-text">Tenant</span></div>
              <p class="text-sm">{existingUser?.tenantId ?? "Your tenant"}</p>
            </div>
          </div>

          <!-- Metadata (existing users only) -->
          {#if existingUser !== null}
            <div class="divider text-xs">Metadata</div>
            <div class="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span class="text-base-content/60 font-semibold">Lifecycle</span>
                <p>
                  <span
                    class="badge badge-sm {existingUser.lifecycle === 'active'
                      ? 'badge-success'
                      : existingUser.lifecycle === 'disabled'
                        ? 'badge-error'
                        : 'badge-warning'}"
                    data-testid="user-lifecycle-badge">{existingUser.lifecycle}</span
                  >
                </p>
              </div>
              <div>
                <span class="text-base-content/60 font-semibold">Created</span>
                <p class="font-mono">{existingUser.createdAt}</p>
              </div>
              <div>
                <span class="text-base-content/60 font-semibold">Updated</span>
                <p class="font-mono">{existingUser.updatedAt}</p>
              </div>
            </div>
          {/if}
        </div>
      </div>

      <!-- Role selection -->
      <div class="card bg-base-200 shadow">
        <div class="card-body">
          <h3 class="card-title text-base">Roles</h3>
          {#if rolesNote !== ""}
            <p class="text-sm" data-testid="user-roles-note">{rolesNote}</p>
            <div>
              <button
                class="btn btn-outline btn-sm"
                data-testid="user-roles-more"
                disabled={loadingMoreRoles}
                onclick={() => void loadMoreRoles()}
              >
                Load more roles
              </button>
            </div>
          {:else if availableRoles.length === 0}
            <p class="text-base-content/50 text-sm">No roles available.</p>
          {/if}
          {#if availableRoles.length > 0}
            <div class="flex flex-col gap-1 max-h-80 overflow-y-auto">
              {#each availableRoles as role (role.id)}
                <label class="label cursor-pointer justify-start gap-3 rounded px-2 hover:bg-base-300">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-sm checkbox-primary"
                    checked={selectedRoleIds.includes(role.id)}
                    disabled={roleChangePending}
                    data-testid="user-role-{role.name}"
                    onchange={(e) => void toggleRole(role.id, e.currentTarget)}
                  />
                  <div class="flex flex-col">
                    <span class="text-sm">{role.name}</span>
                    <span class="text-base-content/50 text-xs">
                      {role.tenantId} &middot; {role.permissions.length} permission{role.permissions.length !== 1 ? "s" : ""}
                    </span>
                  </div>
                  {#if role.system}
                    <span class="badge badge-xs badge-info ml-auto">System</span>
                  {/if}
                </label>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>

    <!-- Database access summary -->
    {#if databasesNote !== ""}
      <p class="text-sm" data-testid="user-databases-note">{databasesNote}</p>
    {:else if databases.length > 0}
      <div class="card bg-base-200 shadow" data-testid="user-database-access">
        <div class="card-body">
          <h3 class="card-title text-base">Database Access</h3>
          {#if !access.known}
            <p class="text-sm" data-testid="user-database-access-unknown">
              Database access is not known. {access.reason} To check one operation, ask the server on
              the Authorize page.
            </p>
          {:else}
            <p class="text-base-content/70 text-sm">
              Databases accessible through assigned roles. Roles of the user's groups are not counted.
            </p>
            <div class="flex flex-wrap gap-2 pt-2">
              {#each access.databases as db (db.name)}
                <span class="badge badge-lg badge-primary gap-1">
                  {db.name}
                </span>
              {/each}
              {#if access.databases.length === 0}
                <span class="text-base-content/50 text-sm">No database access.</span>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    {/if}

    <!-- Certificate bindings (existing users only) -->
    {#if existingUser !== null}
      <div class="card bg-base-200 shadow" data-testid="user-cert-bindings">
        <div class="card-body">
          <h3 class="card-title text-base">Certificate Bindings</h3>
          <p class="text-base-content/70 text-sm">
            Bind a certificate's base64url SHA-256 SPKI thumbprint to this user.
          </p>
          <div class="flex flex-wrap items-end gap-2">
            <label class="form-control grow">
              <div class="label"><span class="label-text">Thumbprint</span></div>
              <input
                type="text"
                class="input input-bordered input-sm w-full font-mono"
                placeholder="Certificate thumbprint"
                data-testid="user-binding-thumbprint"
                bind:value={bindingThumbprint}
              />
            </label>
            <label class="form-control">
              <div class="label"><span class="label-text">Expires (optional)</span></div>
              <input
                type="datetime-local"
                class="input input-bordered input-sm"
                data-testid="user-binding-expiry"
                min={localDateTimeNow()}
                bind:value={bindingExpiry}
              />
            </label>
            <button
              class="btn btn-primary btn-sm"
              data-testid="user-binding-add"
              disabled={busy || bindingThumbprint.trim() === ""}
              onclick={() => void handleAddBinding()}
            >
              Add Binding
            </button>
            <button
              class="btn btn-outline btn-sm"
              data-testid="user-binding-remove"
              disabled={busy || bindingThumbprint.trim() === ""}
              onclick={() => void handleRemoveBinding(bindingThumbprint)}
            >
              Remove Binding
            </button>
          </div>
          {#if certBindings.length === 0}
            <p class="text-base-content/50 pt-2 text-sm" data-testid="user-cert-bindings-empty">
              No certificate bindings.
            </p>
          {:else}
            <ul class="flex flex-col gap-1 pt-2">
              {#each certBindings as binding (binding.thumbprint)}
                <li class="flex items-center gap-2" data-testid="user-binding-row">
                  <span
                    class="font-mono text-xs break-all"
                    data-testid="user-binding-thumbprint-value">{binding.thumbprint}</span
                  >
                  <span class="badge badge-ghost badge-xs">{binding.kind}</span>
                  <span class="text-base-content/60 text-xs">
                    {binding.notAfter !== undefined ? `expires ${binding.notAfter}` : "no expiry"}
                  </span>
                  <button
                    class="btn btn-ghost btn-xs ml-auto"
                    aria-label="Remove binding {binding.thumbprint}"
                    disabled={busy}
                    onclick={() => void handleRemoveBinding(binding.thumbprint)}
                  >
                    Remove
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </div>
    {/if}

    <!-- Action buttons -->
    <div class="flex gap-2 pt-2">
      <button
        class="btn btn-primary btn-sm"
        onclick={() => void handleSave()}
        disabled={saving || username.trim() === ""}
      >
        {#if saving}
          <span class="loading loading-spinner loading-xs"></span>
        {/if}
        {isCreate ? "Create" : "Save"}
      </button>
      <button class="btn btn-ghost btn-sm" onclick={onBack}>
        Cancel
      </button>
      {#if existingUser !== null && !existingUser.system}
        {#if existingUser.lifecycle === "pending"}
          <button
            class="btn btn-outline btn-success btn-sm"
            data-testid="user-activate"
            disabled={busy}
            onclick={() => void handleActivate()}
          >
            Activate
          </button>
        {/if}
        {#if existingUser.lifecycle === "active"}
          <button
            class="btn btn-outline btn-warning btn-sm"
            data-testid="user-suspend"
            disabled={busy}
            onclick={() => (confirmSuspendOpen = true)}
          >
            Suspend
          </button>
        {/if}
        {#if existingUser.lifecycle === "suspended"}
          <button
            class="btn btn-outline btn-success btn-sm"
            data-testid="user-unsuspend"
            disabled={busy}
            onclick={() => void handleSuspend(false)}
          >
            Unsuspend
          </button>
        {/if}
        {#if canEnable(existingUser.lifecycle)}
          <button
            class="btn btn-outline btn-success btn-sm"
            data-testid="user-enable"
            disabled={busy}
            onclick={() => void handleSetEnabled(true)}
          >
            Enable
          </button>
        {/if}
        {#if canDisable(existingUser.lifecycle)}
          <button
            class="btn btn-outline btn-warning btn-sm"
            data-testid="user-disable"
            disabled={busy}
            onclick={() => void handleSetEnabled(false)}
          >
            Disable
          </button>
        {/if}
        <button
          class="btn btn-error btn-sm ml-auto"
          data-testid="user-delete"
          disabled={busy}
          onclick={() => void handleDelete()}
        >
          {confirmDelete ? "Confirm Delete" : "Delete"}
        </button>
      {/if}
    </div>
    <ConfirmDialog
      bind:open={confirmSuspendOpen}
      title="Suspend user"
      message={`Suspend "${username}"? The account moves from active to suspended and every sign-in is refused until you unsuspend it. Its data, roles and certificate bindings are kept.`}
      confirmLabel="Suspend"
      {busy}
      onconfirm={() => handleSuspend(true)}
      data-testid="user-suspend-dialog"
    />
  {/if}
</div>
