<script lang="ts">
  import {
    MODULE_IDS,
    MODULE_REQUIRES,
    MODULES_OFF_KEY,
    modulesFrom,
    parseModulesOff
  } from '#lib/modules.ts';
  import type { ModuleId } from '#lib/modules.ts';
  import { invalidateAppSettings } from '#lib/appSettings.ts';
  import { supabaseClient } from '#lib/supabase.ts';
  import { toaster } from '#lib/toast.ts';
  import { refreshAll } from '$app/navigation';
  import { _ } from 'svelte-i18n';

  /** The stored `modules.off` value (undefined: every module on) */
  let { value }: { value: unknown } = $props();

  let busy = $state(false);
  let off = $derived(parseModulesOff(value));
  let on = $derived(modulesFrom(value));

  /** Switching a module saves at once: it changes the menu for everyone */
  async function toggle(id: ModuleId, enabled: boolean) {
    const next = enabled ? off.filter((m) => m !== id) : [...off, id];
    busy = true;
    try {
      const { error } = next.length
        ? await supabaseClient.from('app_settings').upsert({ key: MODULES_OFF_KEY, value: next })
        : await supabaseClient.from('app_settings').delete().eq('key', MODULES_OFF_KEY);
      if (error) throw error;
      toaster.success({ title: $_('page.settings.toast.saved') });
    } catch (e) {
      toaster.error({ title: (e as Error)?.message ?? String(e) });
    } finally {
      invalidateAppSettings();
      busy = false;
      await refreshAll();
    }
  }
</script>

<h3 id="modules" class="mt-4 mb-1 scroll-mt-20">{$_('page.settings.modules.title')}</h3>
<div class="card p-4 bg-surface-50-950 border border-surface-300-700 flex flex-col gap-4">
  <p class="text-sm text-surface-600-400">{$_('page.settings.modules.intro')}</p>
  {#each MODULE_IDS as id (id)}
    {@const blockedBy = MODULE_REQUIRES[id].find((r) => !on[r])}
    <label class="flex items-start gap-3">
      <input
        type="checkbox"
        class="checkbox mt-1"
        checked={on[id]}
        disabled={busy || !!blockedBy}
        onchange={(e) => toggle(id, e.currentTarget.checked)}
      />
      <span class="flex flex-col">
        <span class="font-medium">{$_(`page.settings.modules.${id}.title`)}</span>
        <span class="text-sm text-surface-600-400">
          {blockedBy
            ? $_('page.settings.modules.needs', {
                values: { module: $_(`page.settings.modules.${blockedBy}.title`) }
              })
            : $_(`page.settings.modules.${id}.description`)}
        </span>
      </span>
    </label>
  {/each}
  <p class="text-sm text-surface-600-400">{$_('page.settings.modules.dataKept')}</p>
</div>
