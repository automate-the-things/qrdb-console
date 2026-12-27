<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  GroupSheet: the create form (?sheet=create-group, group null) or one
  group's detail (?sheet=group-<id>): name, description and the roles every
  member inherits; the detail adds the members and Delete group. The server
  creates and lists groups in the caller's own tenant only, so the form names
  that tenant instead of offering a choice.
-->
<script lang="ts">
  import type { Client, Group, Role } from "@qrdb/sdk";
  import { onMount } from "svelte";
  import { showToast } from "$stores/toast.svelte.ts";
  import {
    Button,
    ConfirmDialog,
    Field,
    Select,
    Sheet,
    TextInput,
    Toggle,
  } from "../../components/ui/index.ts";
  import { errorText } from "../cluster/cluster-form.ts";
  import GroupMembers from "./GroupMembers.svelte";

  let {
    client,
    group,
    onclose,
    oncreated,
    onchanged,
  }: {
    client: Client;
    /** The group shown; null for the create form. */
    group: Group | null;
    onclose: () => void;
    /** A group was created. */
    oncreated: (g: Group) => void;
    /** The group was saved or deleted: the list must reload. */
    onchanged: () => void;
  } = $props();

  let name = $state("");
  let description = $state("");
  let roleIds = $state<string[]>([]);
  let roles = $state<Role[]>([]);
  let rolesError = $state("");
  let nameError = $state("");
  // A server refusal is about the whole form (a role refused by the
  // Security Officer guard, say), not the Name field.
  let saveError = $state("");
  let busy = $state(false);
  let confirmDelete = $state(false);

  let isCreate = $derived(group === null);

  /** Loads the roles of the caller's own tenant, the only ones a group may carry. */
  async function loadRoles(): Promise<void> {
    try {
      const page = await client.roles.list({});
      roles = [...(page.roles ?? [])];
      rolesError = "";
    } catch (err: unknown) {
      roles = [];
      rolesError = `The roles of your tenant did not load: ${errorText(err)}.`;
    }
  }

  function setRole(id: string, on: boolean): void {
    const rest = roleIds.filter((r) => r !== id);
    roleIds = on ? [...rest, id] : rest;
  }

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const n = name.trim();
    nameError = n === "" ? "Enter a group name, unique within its tenant." : "";
    saveError = "";
    if (nameError !== "") return;
    busy = true;
    try {
      if (group === null) {
        const created = await client.groups.create({
          name: n,
          // No tenantId: the server creates in the caller's own tenant and
          // refuses any other.
          description: description.trim(),
          roleIds,
        });
        showToast("success", `Group "${created.name}" created`);
        oncreated(created);
      } else {
        const updated = await client.groups.update({
          id: group.id,
          name: n,
          description: description.trim(),
          roleIds,
        });
        showToast("success", `Group "${updated.name}" saved`);
        onchanged();
      }
    } catch (err: unknown) {
      saveError = `The group was not ${isCreate ? "created" : "saved"}: ${errorText(err)}.`;
      showToast("error", `${errorText(err)}.`);
    } finally {
      busy = false;
    }
  }

  async function remove(): Promise<void> {
    if (group === null) return;
    const g = group;
    busy = true;
    try {
      await client.groups.delete(g.id);
      showToast("success", `Group "${g.name}" deleted`);
      confirmDelete = false;
      onchanged();
      onclose();
    } catch (err: unknown) {
      confirmDelete = false;
      showToast("error", `${errorText(err)}.`);
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    if (group !== null) {
      name = group.name;
      description = group.description;
      roleIds = [...group.roleIds];
    }
    void loadRoles();
  });
</script>

<Sheet
  open
  title={group === null ? "Create group" : `Group ${group.name}`}
  description={group === null
    ? "A set of users of one tenant that share roles."
    : "Members inherit the group's roles."}
  {onclose}
  data-testid={group === null ? "group-create-sheet" : "group-detail-sheet"}
>
  <div class="flex flex-col gap-6">
    <form id="group-form" class="flex flex-col gap-4" onsubmit={(e) => void save(e)} novalidate>
      {#if saveError !== ""}
        <p role="alert" class="text-sm" data-testid="group-save-error">{saveError}</p>
      {/if}
      <Field label="Name" required error={nameError}>
        {#snippet control(c)}<TextInput
            {...c}
            bind:value={name}
            data-testid="group-name"
          />{/snippet}
      </Field>
      <Field label="Description">
        {#snippet control(c)}<TextInput
            {...c}
            bind:value={description}
            data-testid="group-description"
          />{/snippet}
      </Field>
      {#if group === null}
        <div class="flex flex-col gap-1" data-testid="group-tenant">
          <span class="text-sm font-medium">Tenant</span>
          <p class="text-sm">Your tenant</p>
        </div>
      {:else}
        <Field label="Tenant" hint="A group stays in its tenant." required>
          {#snippet control(c)}
            <Select
              {...c}
              options={[{ value: group.tenantId, label: group.tenantId }]}
              value={group.tenantId}
              disabled
              data-testid="group-tenant"
            />
          {/snippet}
        </Field>
      {/if}
      <fieldset class="flex flex-col gap-2" data-testid="group-roles">
        <legend class="mb-2 text-sm font-medium">Roles</legend>
        {#each roles as role (role.id)}
          <Toggle
            checked={roleIds.includes(role.id)}
            label={role.name}
            onchange={(on) => setRole(role.id, on)}
            data-testid={`group-role-${role.name}`}
          />
        {:else}
          <p class="text-sm text-lichen">
            {rolesError !== "" ? rolesError : "Your tenant has no roles yet."}
          </p>
        {/each}
      </fieldset>
    </form>

    {#if group !== null}
      <GroupMembers {client} {group} />
    {/if}
  </div>

  {#snippet footer()}
    <div class="flex w-full items-center gap-2">
      {#if group !== null}
        <Button
          variant="danger"
          disabled={busy}
          onclick={() => (confirmDelete = true)}
          data-testid="group-delete">Delete group</Button
        >
      {/if}
      <span class="flex-1"></span>
      <Button variant="primary" type="submit" form="group-form" {busy} data-testid="group-save"
        >{group === null ? "Create group" : "Save"}</Button
      >
    </div>
  {/snippet}
</Sheet>

{#if group !== null}
  <ConfirmDialog
    bind:open={confirmDelete}
    title="Delete group"
    message={`Delete group "${group.name}". Its members lose the roles it grants; the users themselves stay.`}
    confirmLabel="Delete group"
    danger
    {busy}
    onconfirm={remove}
    data-testid="group-delete-confirm"
  />
{/if}
