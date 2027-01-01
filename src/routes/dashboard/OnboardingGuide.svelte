<script lang="ts">
  import { onMount } from 'svelte';
  import { _ } from 'svelte-i18n';
  import Fa from 'svelte-fa';
  import {
    faArrowRight,
    faCheck,
    faChevronDown,
    faCopy,
    faListCheck,
    faWandMagicSparkles,
    faXmark
  } from '@fortawesome/free-solid-svg-icons';
  import { page } from '$app/state';
  import { PUBLIC_MODE } from '$app/env/public';
  import { clubConfig } from '#lib/clubConfig.ts';
  import { loadAssistantStatus } from '#lib/assistant/client.ts';
  import { assistantHref } from '#lib/assistant/autoOpen.ts';
  import { toaster } from '#lib/toast.ts';
  import utils from '#lib/utils.ts';
  import {
    currentStep,
    doneCount,
    guideVisibility,
    onboardingSteps,
    type OnboardingState,
    type OnboardingStep,
    type StepId
  } from '#lib/onboarding.ts';
  import { loadOnboarding, saveOnboardingState, type OnboardingData } from '#lib/onboardingLoad.ts';

  /**
   * The setup guide for a new club on the dashboard (docs/ONBOARDING.md),
   * for admins only. Steps are done when their data is there; the rules
   * are in #lib/onboarding.ts. Nothing shows while it loads or when a load
   * fails: the dashboard below is the same either way.
   */
  let { userId }: { userId: string } = $props();

  /** Folded to one line in this browser ("Später weitermachen") */
  const COLLAPSED_KEY = 'azumus-onboarding-collapsed';

  let loaded = $state<OnboardingData | null>(null);
  let guideState = $state<OnboardingState>({});
  let assistantReady = $state(false);
  let collapsed = $state(false);
  let saving = $state(false);
  /** Closed in this visit (dismissed, or the ready card closed) */
  let closed = $state(false);

  const forced = page.url.searchParams.has('setup');
  const demo = PUBLIC_MODE === 'DEMO';

  const steps = $derived<OnboardingStep[]>(loaded ? onboardingSteps(loaded.facts, guideState) : []);
  const visibility = $derived(
    loaded && !closed
      ? guideVisibility({ state: guideState, facts: loaded.facts, demo, forced })
      : 'hidden'
  );
  const current = $derived(currentStep(steps));
  const done = $derived(doneCount(steps));
  const percent = $derived(steps.length ? Math.round((done / steps.length) * 100) : 0);

  const checkInHref = $derived.by(() => {
    const t = loaded?.firstTraining;
    if (!t) return null;
    const date = utils
      .getMostRecentDateByWeekday(utils.weekdayToNumber(t.weekday))
      .format('YYYY-MM-DD');
    return `/dashboard/trainings/${t.id}/${date}`;
  });

  onMount(async () => {
    if (demo) return;
    try {
      collapsed = !forced && localStorage.getItem(COLLAPSED_KEY) === '1';
    } catch {
      // Storage blocked: the guide stays open
    }
    loadAssistantStatus().then((s) => (assistantReady = s.configured));
    try {
      const data = await loadOnboarding(userId);
      loaded = data;
      guideState = data.state;
      // Remembered for the club, so the guide stays once the first check-in is in
      if (
        !guideState.startedAt &&
        guideVisibility({ state: guideState, facts: data.facts, demo, forced }) === 'guide'
      ) {
        guideState = await saveOnboardingState(guideState, { startedAt: new Date().toISOString() });
      }
    } catch (err) {
      console.error('Error loading the setup guide:', err);
    }
  });

  async function save(patch: Partial<OnboardingState>) {
    saving = true;
    try {
      guideState = await saveOnboardingState(guideState, patch);
    } catch (err) {
      console.error('Error saving the setup guide:', err);
      toaster.error({ title: $_('page.onboarding.saveError') });
    } finally {
      saving = false;
    }
  }

  function setCollapsed(value: boolean) {
    collapsed = value;
    try {
      if (value) localStorage.setItem(COLLAPSED_KEY, '1');
      else localStorage.removeItem(COLLAPSED_KEY);
    } catch {
      // Only for this visit then
    }
  }

  async function dismiss() {
    await save({ dismissedAt: new Date().toISOString() });
    closed = true;
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(page.url.origin);
      toaster.success({ title: $_('page.onboarding.team.copied') });
    } catch {
      toaster.error({ title: $_('page.onboarding.team.copyFailed') });
    }
  }

  function detail(id: StepId): string {
    const f = loaded?.facts;
    if (!f) return '';
    switch (id) {
      case 'trainings':
        return f.trainings > 0
          ? $_('page.onboarding.trainings.count', { values: { count: f.trainings } })
          : '';
      case 'members':
        return f.members > 0
          ? $_('page.onboarding.members.count', { values: { count: f.members } })
          : '';
      case 'team':
        return f.otherStaff > 0
          ? $_('page.onboarding.team.count', { values: { count: f.otherStaff } })
          : '';
      case 'attendance':
        return f.attendance > 0
          ? $_('page.onboarding.attendance.count', { values: { count: f.attendance } })
          : '';
      default:
        return '';
    }
  }

  const MODULES = [
    { key: 'trial', href: '/dashboard/probetraining' },
    { key: 'exams', href: '/dashboard/exams' },
    { key: 'plan', href: '/dashboard/training-plan' },
    { key: 'assistant', href: '/dashboard/assistant' },
    { key: 'integrations', href: '/dashboard/integrations' }
  ] as const;
</script>

{#if visibility === 'ready'}
  <section
    class="card p-4 sm:p-6 mb-6 flex items-start gap-4 bg-surface-50-950 border border-surface-300-700"
    aria-live="polite"
  >
    <span class="text-4xl leading-none" aria-hidden="true">🎉</span>
    <div class="flex-1 space-y-1">
      <h2 class="h3 mb-0!">{$_('page.onboarding.ready.title')}</h2>
      <p class="text-surface-600-400">
        {$_('page.onboarding.ready.text', { values: { club: clubConfig.name } })}
      </p>
    </div>
    <button
      type="button"
      class="btn-icon preset-tonal-surface"
      aria-label={$_('button.close')}
      onclick={dismiss}
      disabled={saving}
    >
      <Fa icon={faXmark} />
    </button>
  </section>
{:else if visibility === 'guide' && collapsed}
  <button
    type="button"
    class="card w-full mb-6 px-4 py-3 bg-surface-50-950 border border-surface-300-700 flex items-center gap-3 text-left hover:preset-tonal-surface"
    onclick={() => setCollapsed(false)}
  >
    <Fa icon={faListCheck} class="text-primary-500" />
    <span class="flex-1 font-semibold">
      {$_('page.onboarding.collapsed', { values: { done, total: steps.length } })}
    </span>
    <span class="text-sm text-surface-600-400 hidden sm:inline">
      {$_('page.onboarding.resume')}
    </span>
    <Fa icon={faChevronDown} />
  </button>
{:else if visibility === 'guide'}
  <section
    class="card p-4 sm:p-6 mb-6 bg-surface-50-950 border border-surface-300-700"
    aria-labelledby="onboarding-title"
  >
    <div class="flex items-start gap-4">
      <span class="text-4xl leading-none hidden sm:block" aria-hidden="true">🥋</span>
      <div class="space-y-1">
        <h2 id="onboarding-title" class="h3 mb-0!">{$_('page.onboarding.title')}</h2>
        <p class="text-sm sm:text-base text-surface-600-400 mb-0!">
          {$_('page.onboarding.intro', { values: { club: clubConfig.name } })}
        </p>
      </div>
    </div>

    <div
      class="mt-4 h-2 rounded-full bg-surface-200-800 overflow-hidden"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={steps.length}
      aria-valuenow={done}
      aria-label={$_('page.onboarding.progress', { values: { done, total: steps.length } })}
    >
      <div class="h-full bg-primary-500 transition-all" style="width: {percent}%"></div>
    </div>
    <p class="mt-1 text-sm text-surface-600-400">
      {$_('page.onboarding.progress', { values: { done, total: steps.length } })}
    </p>

    <ol class="mt-4 divide-y divide-surface-200-800 border-t border-surface-200-800">
      {#each steps as step, i (step.id)}
        {@const isCurrent = step.id === current}
        {@const info = detail(step.id)}
        <li
          class="flex items-start gap-3 py-3 {isCurrent
            ? '-mx-4 sm:-mx-6 px-4 sm:px-6 bg-primary-500/10'
            : ''}"
          aria-current={isCurrent ? 'step' : undefined}
        >
          <span
            class="flex-none size-8 rounded-full grid place-items-center font-bold border-2 {step.done
              ? 'bg-success-600-400 border-success-600-400 text-white dark:text-black'
              : isCurrent
                ? 'border-primary-500 text-primary-500'
                : 'border-surface-300-700 text-surface-600-400'}"
          >
            {#if step.done}<Fa icon={faCheck} />{:else}{i + 1}{/if}
          </span>
          <div class="flex-1 min-w-0 space-y-1">
            <h3 class="text-base font-semibold flex flex-wrap items-center gap-2 m-0!">
              <span class={step.done ? 'text-surface-600-400 line-through' : ''}>
                {$_(`page.onboarding.${step.id}.title`)}
              </span>
              {#if step.optional}
                <span class="badge text-xs preset-tonal-surface">
                  {$_('page.onboarding.optional')}
                </span>
              {/if}
              {#if step.done}<span class="sr-only">{$_('page.onboarding.done')}</span>{/if}
            </h3>
            <p class="text-sm text-surface-600-400 mb-0!">
              {info || $_(`page.onboarding.${step.id}.text`)}
            </p>

            {#if !step.done}
              <div class="flex flex-wrap gap-2 pt-1">
                {#if step.id === 'club'}
                  <a class="btn btn-sm preset-filled-primary-500" href="/dashboard/settings">
                    <span>{$_('page.onboarding.club.open')}</span>
                    <Fa icon={faArrowRight} />
                  </a>
                  <button
                    type="button"
                    class="btn btn-sm preset-tonal-surface"
                    disabled={saving}
                    onclick={() => save({ clubConfirmed: true })}
                  >
                    {$_('page.onboarding.fine')}
                  </button>
                {:else if step.id === 'trainings'}
                  <a class="btn btn-sm preset-filled-primary-500" href="/dashboard/trainings/new">
                    <span>{$_('page.onboarding.trainings.add')}</span>
                    <Fa icon={faArrowRight} />
                  </a>
                {:else if step.id === 'members'}
                  {#if assistantReady}
                    <a
                      class="btn btn-sm preset-filled-primary-500"
                      href={assistantHref('/dashboard/members', 'members')}
                    >
                      <Fa icon={faWandMagicSparkles} />
                      <span>{$_('page.onboarding.members.import')}</span>
                    </a>
                  {/if}
                  <a
                    class="btn btn-sm {assistantReady
                      ? 'preset-tonal-surface'
                      : 'preset-filled-primary-500'}"
                    href="/dashboard/members"
                  >
                    {$_('page.onboarding.members.add')}
                  </a>
                {:else if step.id === 'team'}
                  <button
                    type="button"
                    class="btn btn-sm preset-filled-primary-500"
                    onclick={copyInvite}
                  >
                    <Fa icon={faCopy} />
                    <span>{$_('page.onboarding.team.copy')}</span>
                  </button>
                  <a class="btn btn-sm preset-tonal-surface" href="/dashboard/users">
                    {$_('page.onboarding.team.users')}
                  </a>
                {:else if step.id === 'attendance'}
                  {#if checkInHref}
                    <a class="btn btn-sm preset-filled-primary-500" href={checkInHref}>
                      <span>{$_('page.onboarding.attendance.open')}</span>
                      <Fa icon={faArrowRight} />
                    </a>
                  {:else}
                    <p class="text-xs text-surface-600-400">
                      {$_('page.onboarding.attendance.needsTraining')}
                    </p>
                  {/if}
                {:else if step.id === 'modules'}
                  <div class="grid w-full gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                    {#each MODULES as m (m.key)}
                      <a
                        class="card border border-surface-200-800 p-3 hover:preset-tonal-surface"
                        href={m.href}
                      >
                        <span class="block font-semibold text-sm">
                          {$_(`page.onboarding.modules.${m.key}.title`)}
                        </span>
                        <span class="block text-xs text-surface-600-400">
                          {$_(`page.onboarding.modules.${m.key}.text`)}
                        </span>
                      </a>
                    {/each}
                  </div>
                  <a class="anchor text-sm" href="/dashboard/settings#modules">
                    {$_('page.onboarding.modules.switch')}
                  </a>
                  <button
                    type="button"
                    class="btn btn-sm preset-tonal-surface"
                    disabled={saving}
                    onclick={() => save({ modulesSeen: true })}
                  >
                    {$_('page.onboarding.fine')}
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        </li>
      {/each}
    </ol>

    <footer class="mt-4 flex flex-wrap justify-between gap-2 text-sm">
      <button type="button" class="anchor" onclick={() => setCollapsed(true)}>
        {$_('page.onboarding.later')}
      </button>
      <button type="button" class="anchor text-surface-600-400" disabled={saving} onclick={dismiss}>
        {$_('page.onboarding.dismiss')}
      </button>
    </footer>
  </section>
{/if}
