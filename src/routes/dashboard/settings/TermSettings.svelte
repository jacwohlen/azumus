<script lang="ts">
  import {
    cleanTerm,
    parseTermOverrides,
    presetTerms,
    TERM_KEYS,
    TERM_LOCALES,
    TERMS_KEY,
    type TermKey,
    type TermLocale,
    type TermOverrides
  } from '#lib/termSettings.ts';
  import { LADDER_PRESETS, presetText } from '#lib/gradeLadders.ts';
  import { defaultTerms } from '#lib/i18n/index.ts';
  import { invalidateAppSettings } from '#lib/appSettings.ts';
  import { supabaseClient } from '#lib/supabase.ts';
  import { toaster } from '#lib/toast.ts';
  import { refreshAll } from '$app/navigation';
  import { _, locale } from 'svelte-i18n';
  import { untrack } from 'svelte';

  /**
   * The club's own words for the glossary (src/lib/termSettings.ts): one row
   * per term, German and English side by side, empty means the built-in
   * word (shown as placeholder). A sport preset fills the rows.
   */
  let { value }: { value: unknown } = $props();

  type Inputs = Record<TermLocale, Record<TermKey, string>>;

  function inputsFrom(overrides: TermOverrides): Inputs {
    const out = {} as Inputs;
    for (const loc of TERM_LOCALES) {
      out[loc] = {} as Record<TermKey, string>;
      for (const key of TERM_KEYS) out[loc][key] = overrides[loc]?.[key] ?? '';
    }
    return out;
  }

  let saved = $derived(parseTermOverrides(value));
  // Starts from what is saved; after a save, what is saved is what was typed
  let inputs = $state(inputsFrom(untrack(() => parseTermOverrides(value))));
  let defaults = $state<Partial<Record<TermLocale, Record<string, string>>>>({});
  $effect(() => {
    for (const loc of TERM_LOCALES) {
      defaultTerms(loc).then((terms) => (defaults[loc] = terms));
    }
  });

  let busy = $state(false);

  /** What the inputs would store: only filled, usable words. */
  let next = $derived(
    parseTermOverrides(
      Object.fromEntries(
        TERM_LOCALES.map((loc) => [
          loc,
          Object.fromEntries(TERM_KEYS.map((key) => [key, inputs[loc][key]]))
        ])
      )
    )
  );
  let invalid = $derived(
    TERM_LOCALES.flatMap((loc) =>
      TERM_KEYS.filter((key) => inputs[loc][key].trim() && !cleanTerm(inputs[loc][key]))
    )
  );
  let dirty = $derived(JSON.stringify(next) !== JSON.stringify(saved));

  function usePreset(id: string) {
    inputs = inputsFrom(presetTerms(id) ?? {});
  }

  async function save() {
    busy = true;
    try {
      const empty = Object.keys(next).length === 0;
      const { error } = empty
        ? await supabaseClient.from('app_settings').delete().eq('key', TERMS_KEY)
        : await supabaseClient.from('app_settings').upsert({ key: TERMS_KEY, value: next });
      if (error) throw error;
      toaster.success({ title: $_('page.settings.terms.saved') });
    } catch (e) {
      toaster.error({
        title: $_('page.settings.terms.error'),
        description: (e as Error)?.message ?? String(e)
      });
    } finally {
      invalidateAppSettings();
      busy = false;
      await refreshAll();
    }
  }
</script>

<h3 id="terms" class="mt-6 mb-1 scroll-mt-20">{$_('page.settings.terms.title')}</h3>
<div class="card p-4 bg-surface-50-950 border border-surface-300-700 flex flex-col gap-4">
  <p class="text-sm text-surface-600-400">{$_('page.settings.terms.intro')}</p>
  <div class="flex flex-wrap items-center gap-2">
    <span class="text-sm">{$_('page.gradeLadders.template.use')}</span>
    {#each LADDER_PRESETS as preset (preset.id)}
      <button
        type="button"
        class="btn btn-sm preset-tonal-primary"
        disabled={busy}
        onclick={() => usePreset(preset.id)}
      >
        {presetText(preset.name, $locale)}
      </button>
    {/each}
  </div>
  <div
    class="hidden sm:grid grid-cols-[minmax(10rem,1fr)_1fr_1fr] gap-3 text-xs text-surface-600-400"
  >
    <span></span>
    <span>Deutsch</span>
    <span>English</span>
  </div>
  <ul class="flex flex-col gap-3 sm:gap-2">
    {#each TERM_KEYS as key (key)}
      <li class="grid grid-cols-2 sm:grid-cols-[minmax(10rem,1fr)_1fr_1fr] gap-x-3 gap-y-1">
        <span class="col-span-2 sm:col-span-1 text-sm font-medium self-center">
          {$_(`page.settings.terms.labels.${key}`)}
        </span>
        {#each TERM_LOCALES as loc (loc)}
          <input
            class="input text-sm {inputs[loc][key].trim() && !cleanTerm(inputs[loc][key])
              ? 'input-error'
              : ''}"
            aria-label="{$_(`page.settings.terms.labels.${key}`)} ({loc === 'de'
              ? 'Deutsch'
              : 'English'})"
            maxlength={80}
            placeholder={defaults[loc]?.[key] ?? ''}
            disabled={busy}
            bind:value={inputs[loc][key]}
          />
        {/each}
      </li>
    {/each}
  </ul>
  {#if invalid.length}
    <p class="text-sm text-error-600-400">{$_('page.settings.terms.invalid')}</p>
  {/if}
  <div class="flex flex-wrap gap-2 justify-end">
    <button
      type="button"
      class="btn preset-tonal-surface"
      disabled={busy || TERM_LOCALES.every((loc) => TERM_KEYS.every((k) => !inputs[loc][k]))}
      onclick={() => (inputs = inputsFrom({}))}
    >
      {$_('page.settings.terms.reset')}
    </button>
    <button
      type="button"
      class="btn preset-filled-primary-500"
      disabled={busy || !dirty || invalid.length > 0}
      onclick={save}
    >
      {$_('page.settings.terms.save')}
    </button>
  </div>
</div>
