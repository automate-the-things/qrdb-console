<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  A document's fields as a form: one input per field, typed from the
  collection schema (or inferred from the value), plus "add field". The
  parent owns the value; every edit goes out through onchange.
-->
<script lang="ts">
  import { Plus, X } from "@lucide/svelte";
  import { Button, IconButton, Select, TextInput, Toggle } from "../ui/index.ts";
  import type { Option } from "../ui/index.ts";

  let {
    schema,
    value,
    onchange,
    oninvalid,
    disabled = false,
  }: {
    schema: Record<string, string>;
    value: Record<string, unknown>;
    onchange: (fields: Record<string, unknown>) => void;
    /** Told after every edit whether any field holds text its type refuses. */
    oninvalid: (invalid: boolean) => void;
    disabled?: boolean;
  } = $props();

  const TYPES: Option[] = ["VARCHAR", "DOUBLE", "BIGINT", "BOOLEAN", "JSON"].map((t) => ({ value: t, label: t }));
  const TEXTAREA =
    "min-h-24 w-full rounded-sm border border-outline bg-basalt p-2 font-mono text-sm text-bone placeholder:text-lichen hover:border-lichen focus-visible:border-verdigris aria-invalid:border-wax";

  const NOT_WHOLE = "Enter a whole number.";
  const NOT_EXACT =
    `This number cannot be saved exactly. Enter a whole number from ${Number.MIN_SAFE_INTEGER} to ` +
    `${Number.MAX_SAFE_INTEGER}, or write it as text, in quotes, in the JSON editor.`;

  // Errors of the number and JSON fields. The refused text stays here and never
  // reaches the document, because the type of a field the schema does not name
  // is inferred from its value.
  let errors: Record<string, string> = $state({});
  let typed: Record<string, string> = $state({});
  // Counts removals by name: a field the schema names stays on screen, and its
  // input is made anew so no unreadable text stays in it.
  let removals: Record<string, number> = $state({});
  let newFieldName = $state("");
  let newFieldType = $state("VARCHAR");
  // Fields the schema does not name: those added here, and those edited here,
  // which keep the type they had. Read from the value again, a DOUBLE would
  // become a BIGINT at the "2" on the way to "2.5".
  let added: Record<string, string> = $state({});

  const merged = $derived.by((): Record<string, string> => {
    const all: Record<string, string> = { ...schema, ...added };
    for (const key of Object.keys(value)) {
      if (all[key] === undefined) all[key] = inferType(value[key]);
    }
    return all;
  });
  const sorted = $derived(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b)));

  function inferType(v: unknown): string {
    if (typeof v === "boolean") return "BOOLEAN";
    if (typeof v === "number") return Number.isInteger(v) ? "BIGINT" : "DOUBLE";
    if (typeof v === "object" && v !== null) return "JSON";
    return "VARCHAR";
  }

  function parse(type: string, raw: unknown): unknown {
    switch (type.toUpperCase()) {
      case "DOUBLE": {
        const n = parseFloat(String(raw));
        return Number.isNaN(n) ? 0.0 : n;
      }
      case "BIGINT":
        return Number(String(raw).trim());
      case "BOOLEAN":
        return Boolean(raw);
      case "JSON":
        return JSON.parse(String(raw));
      default:
        return String(raw);
    }
  }

  function display(name: string, type: string): string {
    const text = typed[name];
    if (text !== undefined) return text;
    const v = value[name];
    if (v === undefined || v === null) return "";
    if (type.toUpperCase() === "JSON" && typeof v === "object") return JSON.stringify(v, null, 2);
    return String(v);
  }

  function set(name: string, type: string, raw: unknown): void {
    onchange({ ...value, [name]: parse(type, raw) });
  }

  function without<T>(map: Record<string, T>, name: string): Record<string, T> {
    const rest = { ...map };
    delete rest[name];
    return rest;
  }

  /** Records the error of a field ("" when it is right) and tells the parent. */
  function setError(name: string, error: string): void {
    errors = error === "" ? without(errors, name) : { ...errors, [name]: error };
    oninvalid(Object.keys(errors).length > 0);
  }

  function remove(name: string): void {
    typed = without(typed, name);
    removals = { ...removals, [name]: (removals[name] ?? 0) + 1 };
    setError(name, "");
    const next = { ...value };
    delete next[name];
    if (added[name] !== undefined) added = without(added, name);
    onchange(next);
  }

  /** Takes the text of a number or JSON field; only valid text changes the document. */
  function setChecked(name: string, type: string, raw: string, error: string): void {
    if (schema[name] === undefined) added = { ...added, [name]: type };
    typed = { ...typed, [name]: raw };
    setError(name, error);
    if (error === "") set(name, type, raw);
  }

  /**
   * Whether a number as typed is outside the range of a double: too large, so
   * it is read as infinity, or not zero but too small, so it is read as zero.
   */
  function outOfRange(literal: string): boolean {
    const n = Number(literal);
    return !Number.isFinite(n) || (n === 0 && /^[^eE]*[1-9]/.test(literal));
  }

  /**
   * Whether a JSON number denotes a whole number, however it is written. Told
   * from its digits, because a large fraction is read as a whole number.
   */
  function isWhole(literal: string): boolean {
    const [mantissa = "", exponent = "0"] = literal.toLowerCase().split("e");
    const [whole = "", fraction = ""] = mantissa.split(".");
    const digits = whole + fraction;
    if (!/[1-9]/.test(digits)) return true;
    // One backward pass: some engines retry /0+$/ from every zero of a long run.
    let end = digits.length;
    while (digits[end - 1] === "0") end--;
    // The power of ten of the last digit that is not zero.
    return Number(exponent) - fraction.length + (digits.length - end) >= 0;
  }

  /**
   * The first number of a valid JSON text that a JavaScript number cannot
   * hold: a whole number outside the safe range, however it is written, or one
   * outside the range of a double.
   * Strings are matched first, so digits inside them are never read as numbers.
   */
  function unsafeNumber(json: string): string | undefined {
    const tokens = json.match(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g) ?? [];
    return tokens.find((token) => {
      if (token.startsWith('"')) return false;
      return outOfRange(token) || (isWhole(token) && !Number.isSafeInteger(Number(token)));
    });
  }

  function setJson(name: string, raw: string): void {
    let error = "";
    try {
      JSON.parse(raw);
      const unsafe = unsafeNumber(raw);
      if (unsafe !== undefined) {
        error = `The number ${unsafe} cannot be saved exactly. Write it as text, in quotes.`;
      }
    } catch {
      error = "Invalid JSON syntax.";
    }
    setChecked(name, "JSON", raw, error);
  }

  /**
   * Why the text of a BIGINT field cannot be saved, or "". A number outside
   * the safe range would be rounded, or stored as text where no schema says
   * the field is a number.
   */
  function wholeNumberError(text: string): string {
    if (!/^(-?\d+)?$/.test(text)) return NOT_WHOLE;
    return Number.isSafeInteger(Number(text)) ? "" : NOT_EXACT;
  }

  function setNumber(name: string, type: string, input: HTMLInputElement): void {
    const text = input.value.trim();
    // A number input reports text it cannot read as an empty value.
    const readable = !input.validity.badInput;
    switch (type.toUpperCase()) {
      case "BIGINT":
        setChecked(name, type, input.value, readable ? wholeNumberError(text) : NOT_WHOLE);
        break;
      case "DOUBLE":
        setChecked(name, type, input.value, readable && !outOfRange(text) ? "" : "Enter a number.");
        break;
      default:
        set(name, type, input.value);
    }
  }

  function defaultFor(type: string): unknown {
    switch (type) {
      case "DOUBLE":
        return 0.0;
      case "BIGINT":
        return 0;
      case "BOOLEAN":
        return false;
      case "JSON":
        return {};
      default:
        return "";
    }
  }

  function addField(): void {
    const name = newFieldName.trim();
    if (name === "" || merged[name] !== undefined) return;
    added = { ...added, [name]: newFieldType };
    onchange({ ...value, [name]: defaultFor(newFieldType) });
    newFieldName = "";
  }
</script>

<div class="flex flex-col gap-4">
  {#each sorted as [name, type] (name)}
    {@const upper = type.toUpperCase()}
    <div class="flex flex-col gap-1">
      <div class="flex items-center justify-between gap-2">
        <label for="field-{name}" class="text-sm font-medium text-bone">
          {name} <span class="ml-1 text-xs font-normal text-lichen">{type}</span>
        </label>
        {#if !disabled}
          <IconButton icon={X} size="sm" label="Remove field {name}" onclick={() => remove(name)} />
        {/if}
      </div>
      {#if upper === "BOOLEAN"}
        <Toggle
          id="field-{name}"
          label={value[name] ? "true" : "false"}
          checked={Boolean(value[name])}
          {disabled}
          onchange={(on) => set(name, type, on)}
        />
      {:else if upper === "JSON"}
        <textarea
          id="field-{name}"
          class={TEXTAREA}
          rows="4"
          {disabled}
          aria-invalid={errors[name] ? true : undefined}
          aria-describedby={errors[name] ? `field-${name}-error` : undefined}
          value={display(name, type)}
          oninput={(e) => setJson(name, e.currentTarget.value)}
        ></textarea>
      {:else}
        {#key removals[name]}
          <TextInput
            id="field-{name}"
            type={upper === "DOUBLE" || upper === "BIGINT" ? "number" : "text"}
            step={upper === "DOUBLE" ? "any" : upper === "BIGINT" ? "1" : undefined}
            {disabled}
            aria-invalid={errors[name] ? true : undefined}
            aria-describedby={errors[name] ? `field-${name}-error` : undefined}
            value={display(name, type)}
            oninput={(e: Event & { currentTarget: HTMLInputElement }) => setNumber(name, type, e.currentTarget)}
          />
        {/key}
      {/if}
      {#if errors[name]}
        <p id="field-{name}-error" class="text-xs text-wax-fg" role="alert">{errors[name]}</p>
      {/if}
    </div>
  {/each}

  <div class="flex items-end gap-2 border-t border-pewter pt-4">
    <div class="flex flex-1 flex-col gap-1">
      <label for="new-field-name" class="text-sm font-medium text-bone">Field name</label>
      <TextInput
        id="new-field-name"
        placeholder="New field name"
        {disabled}
        bind:value={newFieldName}
        onkeydown={(e: KeyboardEvent) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addField();
          }
        }}
      />
    </div>
    <div class="flex w-32 flex-col gap-1">
      <label for="new-field-type" class="text-sm font-medium text-bone">Type</label>
      <Select id="new-field-type" options={TYPES} {disabled} bind:value={newFieldType} />
    </div>
    <Button icon={Plus} {disabled} onclick={addField} aria-label="Add field">Add</Button>
  </div>
</div>
