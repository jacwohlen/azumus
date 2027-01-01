<script lang="ts">
  import { moduleOn } from '#lib/modules.ts';
  import { navigating, page } from '$app/state';
  import { preloadCode } from '$app/navigation';
  import Fa from 'svelte-fa';
  import {
    faAward,
    faCalendarCheck,
    faChartSimple,
    faList,
    faUser,
    faIdCard,
    faUserPlus,
    faUsersGear,
    faGear,
    faFileExport,
    faCalendarDays,
    faSun,
    faMoon,
    faPlug,
    faClipboardList,
    faWandMagicSparkles
  } from '@fortawesome/free-solid-svg-icons';
  import type { SubmitFunction } from '$app/forms';
  import { supabaseClient } from '#lib/supabase.ts';
  import { clearQueryCache } from '#lib/queryCache.ts';
  import { enhance } from '$app/forms';
  import type { LayoutData } from './$types';
  import { _ } from 'svelte-i18n';
  import type { Snippet } from 'svelte';
  import AppToaster from '#lib/components/AppToaster.svelte';
  import LanguageSwitcher from '#lib/components/LanguageSwitcher.svelte';

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  let isAdmin = $derived(data.userProfile?.role === 'admin');

  // Daten-Assistent: hydrated from dashboard/+layout.server.ts (no extra GET /api/assistant)
  let assistantConfigured = $derived(Boolean(data.assistantConfigured));

  const submitLogout: SubmitFunction = async ({ cancel }) => {
    clearQueryCache();
    const { error } = await supabaseClient.auth.signOut({ scope: 'local' });
    if (error) {
      console.log(error);
    }
    cancel();
  };

  const navTabs = [
    { id: 'today', href: '/dashboard', label: 'page.dashboard.today', icon: faCalendarCheck },
    {
      id: 'trainings',
      href: '/dashboard/trainings',
      label: 'page.dashboard.trainings',
      icon: faList
    },
    {
      id: 'events',
      href: '/dashboard/events',
      label: 'page.dashboard.events',
      icon: faCalendarDays
    },
    { id: 'exams', href: '/dashboard/exams', label: 'page.dashboard.exams', icon: faAward },
    { id: 'members', href: '/dashboard/members', label: 'page.dashboard.members', icon: faUser },
    {
      id: 'probetraining',
      href: '/dashboard/probetraining',
      label: 'page.dashboard.probetraining',
      icon: faUserPlus
    },
    { id: 'stats', href: '/dashboard/stats', label: 'page.dashboard.stats', icon: faChartSimple }
  ].filter((tab) => tab.id !== 'exams' || moduleOn('exams'));

  let activeTab = $derived.by(() => {
    const id = page.route.id;
    if (id === '/dashboard') return 'today';
    if (id?.startsWith('/dashboard/training')) return 'trainings';
    if (id?.startsWith('/dashboard/events')) return 'events';
    if (id?.startsWith('/dashboard/exams')) return 'exams';
    if (id?.startsWith('/dashboard/members')) return 'members';
    if (id?.startsWith('/dashboard/probetraining')) return 'probetraining';
    if (id?.startsWith('/dashboard/stats')) return 'stats';
    if (id?.startsWith('/dashboard/users')) return 'users';
    if (id?.startsWith('/dashboard/settings')) return 'settings';
    if (id?.startsWith('/dashboard/integrations')) return 'integrations';
    if (id?.startsWith('/dashboard/reports')) return 'reports';
    if (id?.startsWith('/dashboard/js')) return 'js';
    if (id?.startsWith('/dashboard/assistant')) return 'assistant';
    return 'today';
  });

  function getInitials(): string {
    // Email-code accounts carry no full_name, fall back to the email.
    let fullname: string = data.session.user.user_metadata?.full_name ?? '';
    if (!fullname) {
      return (data.session.user.email ?? '').charAt(0).toUpperCase();
    }
    const arr = fullname.split(' ');
    if (arr?.length >= 2) {
      return arr[0].charAt(0) + arr[1].charAt(0);
    } else {
      return arr[0].charAt(0);
    }
  }

  let popoverOpen = $state(false);
  let avatarError = $state(false);
  let isDark = $state(
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  function persistThemeCookie(dark: boolean) {
    document.cookie = `azumus_theme=${dark ? 'dark' : 'light'}; path=/; max-age=31536000; SameSite=Lax`;
  }

  function toggleDarkMode() {
    isDark = !isDark;
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
    persistThemeCookie(isDark);
  }

  import { onMount } from 'svelte';
  onMount(() => {
    const saved = localStorage.getItem('theme');
    const dark =
      saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    isDark = dark;
    persistThemeCookie(dark);

    // Prewarm the main nav tabs' JS chunks during idle time so first taps
    // (especially on phones without mouse hover) never wait on JS downloads.
    const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saveData) return;
    const warm = () => {
      for (const href of [
        '/dashboard',
        '/dashboard/trainings',
        '/dashboard/events',
        '/dashboard/exams',
        '/dashboard/members',
        '/dashboard/probetraining'
      ] as const) {
        void preloadCode(href);
      }
    };
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(warm, { timeout: 2500 });
      return () => cancelIdleCallback(id);
    }
    const timer = setTimeout(warm, 1200);
    return () => clearTimeout(timer);
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape' && popoverOpen) popoverOpen = false;
  }}
/>

<div class="h-full flex flex-col overflow-hidden print:h-auto print:overflow-visible">
  <!-- Header -->
  <header class="bg-surface-100-900 relative flex items-center px-2 print:hidden">
    {#if navigating.to}
      <div
        class="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden z-50"
        aria-hidden="true"
      >
        <div class="nav-progress-bar h-full bg-primary-500"></div>
      </div>
    {/if}
    <div class="flex-1 min-w-0 nav-scroll">
      <nav aria-label={$_('page.dashboard.today')}>
        <div role="tablist" data-scope="tabs" data-part="list">
          {#each navTabs as tab (tab.id)}
            {@const selected = activeTab === tab.id}
            <a
              href={tab.href}
              role="tab"
              aria-selected={selected}
              aria-label={$_(tab.label)}
              title={$_(tab.label)}
              data-scope="tabs"
              data-part="trigger"
              data-selected={selected ? '' : undefined}
              class="shrink-0 whitespace-nowrap"
            >
              <Fa icon={tab.icon} class="nav-icon" />
              <span class="hidden sm:inline">{$_(tab.label)}</span>
            </a>
          {/each}
        </div>
      </nav>
    </div>

    <!-- Profile avatar -->
    <div class="shrink-0 flex items-center pr-2 relative">
      <button
        type="button"
        class="nav-avatar relative cursor-pointer flex items-center justify-center"
        aria-label={$_('page.club.accountMenu')}
        aria-expanded={popoverOpen}
        onclick={() => (popoverOpen = !popoverOpen)}
      >
        {#if isAdmin && (data.pendingUsers > 0 || data.integrationAlert)}
          <span
            class="absolute -top-1 -right-0 size-3 rounded-full bg-warning-500 ring-2 ring-surface-100-900"
            aria-hidden="true"
          ></span>
        {/if}
        {#if data.session.user.user_metadata.avatar_url && !avatarError}
          <img
            src={data.session.user.user_metadata.avatar_url}
            alt={$_('page.dashboard.myProfile')}
            class="size-8 rounded-full object-cover hover:ring-2 ring-primary-600-400"
            onerror={() => (avatarError = true)}
          />
        {:else}
          <div
            class="size-8 rounded-full bg-surface-200-800 flex items-center justify-center text-xs font-bold hover:ring-2 ring-primary-600-400"
          >
            {getInitials()}
          </div>
        {/if}
      </button>
      {#if popoverOpen}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="fixed inset-0 z-40" onclick={() => (popoverOpen = false)}></div>
        <div
          class="absolute right-0 top-full mt-2 card p-4 w-64 shadow-xl z-50 bg-surface-50-950 border border-surface-300-700"
        >
          {#if isAdmin}
            <a
              href="/dashboard/users"
              class="btn preset-tonal-surface w-full mb-2"
              onclick={() => (popoverOpen = false)}
            >
              <Fa icon={faUsersGear} />
              <span>{$_('page.dashboard.users')}</span>
              {#if data.pendingUsers > 0}
                <span
                  class="badge preset-filled-warning-500 text-xs"
                  title={$_('page.users.pendingCount', { values: { count: data.pendingUsers } })}
                >
                  {data.pendingUsers}
                </span>
              {/if}
            </a>
            <a
              href="/dashboard/settings"
              class="btn preset-tonal-surface w-full mb-2"
              onclick={() => (popoverOpen = false)}
            >
              <Fa icon={faGear} />
              <span>{$_('page.dashboard.settings')}</span>
            </a>
            <a
              href="/dashboard/integrations"
              class="btn preset-tonal-surface w-full mb-2"
              onclick={() => (popoverOpen = false)}
            >
              <Fa icon={faPlug} />
              <span>{$_('page.dashboard.integrations')}</span>
              {#if data.integrationAlert}
                <span
                  class="size-2.5 rounded-full bg-warning-500"
                  role="img"
                  aria-label={$_('page.dashboard.integrationsAlert')}
                  title={$_('page.dashboard.integrationsAlert')}
                ></span>
              {/if}
            </a>
            <a
              href="/dashboard/reports"
              class="btn preset-tonal-surface w-full mb-2"
              onclick={() => (popoverOpen = false)}
            >
              <Fa icon={faClipboardList} />
              <span>{$_('page.dashboard.reports')}</span>
            </a>
          {/if}
          {#if assistantConfigured && moduleOn('assistant') && (data.canWrite || data.canPlanTrainings)}
            <a
              href="/dashboard/assistant"
              class="btn preset-tonal-surface w-full mb-2"
              onclick={() => (popoverOpen = false)}
            >
              <Fa icon={faWandMagicSparkles} />
              <span>{$_('page.dashboard.assistant')}</span>
            </a>
          {/if}
          {#if data.jsEnabled}
            <a
              href="/dashboard/js"
              class="btn preset-tonal-surface w-full mb-2"
              onclick={() => (popoverOpen = false)}
            >
              <Fa icon={faFileExport} />
              <span>{$_('page.dashboard.js')}</span>
            </a>
          {/if}
          <a
            href="/club"
            class="btn preset-tonal-surface w-full mb-2"
            onclick={() => (popoverOpen = false)}
          >
            <Fa icon={faIdCard} />
            <span>{$_('page.dashboard.myProfile')}</span>
          </a>
          <button
            type="button"
            class="btn preset-tonal-surface w-full mb-2"
            onclick={toggleDarkMode}
          >
            <Fa icon={isDark ? faSun : faMoon} />
            <span>{isDark ? $_('button.lightMode') : $_('button.darkMode')}</span>
          </button>
          <div class="mb-2">
            <LanguageSwitcher onselect={() => (popoverOpen = false)} />
          </div>
          <form action="/logout" method="POST" use:enhance={submitLogout}>
            <button type="submit" class="btn preset-tonal-surface w-full">
              {$_('button.logout')}
            </button>
          </form>
        </div>
      {/if}
    </div>
  </header>

  <!-- Main content -->
  <main class="flex-1 overflow-auto print:overflow-visible">
    <div class="max-w-4xl px-3 sm:px-4 py-2 mx-auto">
      {@render children()}
    </div>
  </main>
</div>

<AppToaster />
