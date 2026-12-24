<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  Toggle: an on/off switch (role="switch") with its label beside it.
  Space and Enter flip it; `onchange` gets the new state.
-->
<script lang="ts">
  let {
    checked = $bindable(false),
    label,
    hint = "",
    disabled = false,
    id: idProp,
    onchange,
    ...rest
  }: {
    checked?: boolean;
    label: string;
    hint?: string;
    disabled?: boolean;
    id?: string;
    onchange?: (checked: boolean) => void;
    "data-testid"?: string;
  } = $props();

  const uid = $props.id();
  const id = $derived(idProp ?? uid);

  function flip(): void {
    if (disabled) return;
    checked = !checked;
    onchange?.(checked);
  }
</script>

<div class="flex items-start gap-3">
  <button
    {...rest}
    {id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-describedby={hint ? `${id}-hint` : undefined}
    {disabled}
    class="relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-(--motion-state) disabled:cursor-not-allowed disabled:opacity-50 {checked
      ? 'border-verdigris bg-verdigris'
      : 'border-outline bg-basalt'}"
    onclick={flip}
  >
    <span
      class="size-3.5 rounded-full transition-transform duration-(--motion-state) {checked
        ? 'translate-x-4.5 bg-on-verdigris'
        : 'translate-x-0.5 bg-lichen'}"
      aria-hidden="true"
    ></span>
  </button>
  <div class="flex flex-col">
    <label for={id} class="text-sm text-bone">{label}</label>
    {#if hint}<span id="{id}-hint" class="text-xs text-lichen">{hint}</span>{/if}
  </div>
</div>
