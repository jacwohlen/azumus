<script lang="ts">
  import {
    MODULE_IDS,
    MODULE_REQUIRES,
    MODULES_OFF_KEY,
    modulesFrom,
    parseModulesOff,
    type ModuleId
  } from '#lib/modules.ts';
  import { invalidateAppSettings } from '#lib/appSettings.ts';
  import { supabaseClient } from '#lib/supabase.ts';
  import { toaster } from '#lib/toast.ts';
  import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
  import { refreshAll } from '$app/navigation';
  import { _ } from 'svelte-i18n';
  import Fa from 'svelte-fa';
  import { faChevronRight, faPowerOff } from '@fortawesome/free-solid-svg-icons';

  /**
   * The club's modules (src/lib/modules.ts), switched like the J+S module on
   * the Integrations page: one row per module, a switch button, switching off
   * asks first. Saves at once, since it changes the menu for everyone.
   */
  let { value }: { value: unknown } = $props();

  let busy = $state(false);
  let confirming = $state<ModuleId | null>(null);
  let off = $derived(parseModulesOff(value));
  let on = $derived(modulesFrom(value));

  const title = (id: ModuleId) => $_(`page.settings.modules.${id}.title`);

  /** Modules that go off with this one (exams with grades) */
  function dependents(id: ModuleId): ModuleId[] {
    return MODULE_IDS.filter((m) => MODULE_REQUIRES[m].includes(id) && on[m]);
  }

  async function set(id: ModuleId, enabled: boolean) {
    confirming = null;
    const next = enabled ? off.filter((m) => m !== id) : [...off, id];
    busy = true;
    try {
      const { error } = next.length
        ? await supabaseClient.from('app_settings').upsert({ key: MODULES_OFF_KEY, value: next })
        : await supabaseClient.from('app_settings').delete().eq('key', MODULES_OFF_KEY);
      if (error) throw error;
      toaster.success({
        title: $_(
          enabled ? 'page.settings.modules.switchedOn' : 'page.settings.modules.switchedOff',
          {
            values: { module: title(id) }
          }
        )
      });
    } catch (e) {
      toaster.error({
        title: $_('page.settings.modules.error'),
        description: (e as Error)?.message ?? String(e)
      });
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
  <ul class="flex flex-col divide-y divide-surface-200-800">
    {#each MODULE_IDS as id (id)}
      {@const blockedBy = MODULE_REQUIRES[id].find((r) => !on[r])}
      <li class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
        <div class="flex-1 min-w-48">
          <div class="flex items-center gap-2">
            <span class="font-semibold">{title(id)}</span>
            {#if !on[id]}
              <span class="chip preset-tonal-warning text-xs">
                {$_('page.integrations.disabled')}
              </span>
            {/if}
          </div>
          <p class="text-sm text-surface-600-400">
            {blockedBy
              ? $_('page.settings.modules.needs', { values: { module: title(blockedBy) } })
              : $_(`page.settings.modules.${id}.description`)}
          </p>
        </div>
        {#if id === 'grades' && on.grades}
          <a href="/dashboard/settings/grades" class="btn btn-sm preset-tonal-primary">
            <span>{$_('page.gradeLadders.edit')}</span>
            <Fa icon={faChevronRight} />
          </a>
        {/if}
        <button
          type="button"
          class="btn btn-sm {on[id] ? 'preset-tonal-surface' : 'preset-filled-primary-500'}"
          disabled={busy || !!blockedBy}
          onclick={() => (on[id] ? (confirming = id) : set(id, true))}
        >
          <Fa icon={faPowerOff} />
          <span>
            {on[id]
              ? $_('page.integrations.switch.turnOff')
              : $_('page.integrations.switch.turnOn')}
          </span>
        </button>
      </li>
    {/each}
  </ul>
  <p class="text-sm text-surface-600-400">
    {$_('page.settings.modules.more')}
    <a href="/dashboard/integrations" class="anchor">{$_('page.settings.modules.integrations')}</a>
  </p>
</div>

{#if confirming}
  {@const id = confirming}
  {@const also = dependents(id)}
  <ConfirmDialog
    title={$_('page.settings.modules.confirmTitle', { values: { module: title(id) } })}
    message={$_('page.integrations.switch.confirm.module') +
      (also.length
        ? ' ' +
          $_('page.settings.modules.confirmAlso', {
            values: { modules: also.map(title).join(', ') }
          })
        : '')}
    confirmLabel={$_('page.integrations.switch.turnOff')}
    {busy}
    oncancel={() => (confirming = null)}
    onconfirm={() => set(id, false)}
  />
{/if}
