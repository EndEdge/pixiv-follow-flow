<script lang="ts">
  import { t } from '@/lib/i18n.svelte';
  import { tick } from 'svelte';
  import check from '@/assets/check.svg?src';
  import folderSvg from '@/assets/folder.svg?src';
  import type { TemplateData } from '@/sites/base/downloadConfig';

  let { name, label, value, placeholder, disabled, templates, onapply }: {
    name: string;
    label: string;
    value: string;
    placeholder: string;
    disabled: boolean;
    templates: Partial<TemplateData>;
    onapply: (template: string) => void;
  } = $props();

  let input: HTMLInputElement;
  let pending = $state<string | null>(null);
  const draft = $derived(pending ?? value);
  const unchanged = $derived(disabled || draft === value);

  async function focusAt(position: number) {
    await tick();
    input.focus();
    input.setSelectionRange(position, position);
  }

  function insert(template: string) {
    const start = input.selectionStart ?? draft.length;
    const end = input.selectionEnd ?? start;
    pending = draft.slice(0, start) + template + draft.slice(end);
    void focusAt(start + template.length);
  }
</script>

<div class="input-group input-group-divider grid-cols-[auto_1fr_auto]">
  <button type="button" class="[&:not([disabled])]:variant-soft-primary" disabled={unchanged}
    aria-label={t('flow.resetLabeledPath', {label})} title={t('flow.resetPath')}
    onclick={() => { pending = null; void focusAt(value.length); }}>
    <i class="w-6 fill-current">{@html folderSvg}</i>
  </button>
  <input type="text" {name} aria-label={label} {placeholder} {disabled} bind:this={input}
    value={disabled ? '' : draft} oninput={(event) => { pending = event.currentTarget.value; }} />
  <button type="button" class="variant-soft-surface [&:not([disabled])]:variant-soft-primary"
    aria-label={t('flow.applyLabeledPath', {label})} title={t('flow.applyPath')} disabled={unchanged}
    onclick={() => { onapply(draft); pending = null; }}>
    <i class="w-6 fill-current">{@html check}</i>
  </button>
</div>
<div class="flex flex-wrap self-start gap-y-1 gap-x-2">
  {#each Object.entries(templates) as [template, description]}
    <button type="button" class="chip variant-soft hover:variant-filled" {disabled}
      onclick={() => insert('{' + template + '}')}>{description}</button>
  {/each}
</div>
