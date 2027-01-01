<script lang="ts">
  import Fa from 'svelte-fa';
  import {
    faClipboardCheck,
    faChevronRight,
    faChevronLeft,
    faCalendarDays,
    faLocationDot,
    faUsers
  } from '@fortawesome/free-solid-svg-icons';
  import type { Training, Event } from '#lib/models.ts';
  import dayjs, { type Dayjs } from 'dayjs';
  import utils from '#lib/utils.ts';
  import { _ } from 'svelte-i18n';
  import RecentAchievements from '#lib/components/RecentAchievements.svelte';
  import { formatTime } from '#lib/trainingUtils.ts';
  import { formatEventDates } from '#lib/eventUtils.ts';

  import type { PageData } from './$types';
  import { loadDayOverview } from './dayOverview';
  import OnboardingGuide from './OnboardingGuide.svelte';

  export let data: PageData;

  let date: Dayjs = dayjs(data.date);
  let loadedDate: Dayjs = dayjs(data.date);
  const dateFormat = 'YYYY-MM-DD';
  let trainings: Training[] = data.day.trainings;
  let todayEvents: Event[] = data.day.events;
  let loadingDay = false;
  // Answers of an earlier day that arrive late are dropped
  let shown = 0;

  async function showDay(next: Dayjs) {
    date = next;
    const request = ++shown;
    loadingDay = true;
    try {
      const day = await loadDayOverview(next);
      if (request !== shown) return;
      loadedDate = next;
      trainings = day.trainings;
      todayEvents = day.events;
    } catch (e) {
      if (request !== shown) return;
      console.error('Failed to load day overview:', e);
      date = loadedDate;
    } finally {
      if (request === shown) loadingDay = false;
    }
  }

  function adjacentDay(offset: number): Dayjs {
    return utils.getMostRecentDateByWeekday(date.add(offset, 'days').day());
  }

  function preloadDay(offset: number) {
    void loadDayOverview(adjacentDay(offset));
  }

  function nextDay() {
    showDay(adjacentDay(1));
  }

  function previousDay() {
    showDay(adjacentDay(-1));
  }
</script>

{#if data.isAdmin}
  <OnboardingGuide userId={data.session.user.id} />
{/if}

<div class="page-header">
  <div>
    <button
      class="btn preset-tonal-surface"
      aria-label="{$_('button.day')} -1"
      onpointerenter={() => preloadDay(-1)}
      onfocus={() => preloadDay(-1)}
      onclick={previousDay}
    >
      <Fa icon={faChevronLeft} /><span class="hidden sm:inline">{$_('button.day')}</span>
    </button>
  </div>
  <div class="text-center">
    <h1 class="mb-0!">{date.format('dddd')}</h1>
    <p class="text-xs text-surface-600-400">{date.format('DD.MM.YYYY')}</p>
  </div>
  <div>
    <button
      class="btn preset-tonal-surface"
      aria-label="{$_('button.day')} +1"
      onpointerenter={() => preloadDay(1)}
      onfocus={() => preloadDay(1)}
      onclick={nextDay}
    >
      <span class="hidden sm:inline">{$_('button.day')}</span><Fa icon={faChevronRight} />
    </button>
  </div>
</div>

<!-- Trainings Section -->
<section class="mb-6 transition-opacity {loadingDay ? 'opacity-50 pointer-events-none' : ''}">
  {#if trainings.length == 0}
    <div class="empty-state">
      {$_('page.dashboard.noTrainingsToday')}
    </div>
  {:else}
    <ul class="flex flex-col gap-2">
      {#each trainings as t (t.id)}
        <li class="list-item">
          <span class="training-time">
            <span class="font-bold">{formatTime(t.dateFrom)}</span>
            {#if t.dateTo}
              <span class="text-xs text-surface-600-400">{formatTime(t.dateTo)}</span>
            {/if}
          </span>
          <span class="list-item-content">
            <dt class="font-bold truncate">{t.title}</dt>
            {#if t.section}
              <dd class="text-surface-600-400 text-sm truncate">{t.section}</dd>
            {/if}
          </span>
          <span class="flex-none">
            <a
              class="btn preset-tonal-primary"
              href="/dashboard/trainings/{t.id}/{loadedDate.format(dateFormat)}"
              aria-label={$_('button.trackAttendance')}
            >
              <Fa icon={faClipboardCheck} />
              <span class="hidden sm:inline">{$_('button.trackAttendance')}</span>
            </a>
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<!-- Today's Events Section -->
<section class="mb-6">
  {#if todayEvents.length > 0}
    <ul class="flex flex-col gap-2">
      {#each todayEvents as event (event.id)}
        <li class="list-item">
          <div class="relative inline-block flex-none">
            <div class="entity-badge">
              <Fa icon={faCalendarDays} size="lg" />
            </div>
          </div>
          <span class="list-item-content">
            <dt class="font-bold truncate">
              {event.title}
            </dt>
            {#if event.description}
              <dd class="text-surface-600-400 text-sm truncate">
                {event.description}
              </dd>
            {/if}
            <dd class="flex items-center gap-2 text-sm text-surface-600-400">
              <span class="meta-item">
                <Fa icon={faCalendarDays} size="sm" />
                {formatEventDates(event)}
              </span>
              {#if event.location}
                <span class="meta-item truncate">
                  <Fa icon={faLocationDot} size="sm" />
                  {event.location}
                </span>
              {/if}
              <span class="meta-item">
                <Fa icon={faUsers} size="sm" />
                {event.section}
              </span>
            </dd>
          </span>
          <span class="flex-none">
            <a class="btn preset-tonal-primary" href="/dashboard/events/{event.id}">
              <Fa icon={faClipboardCheck} />
              <span class="hidden sm:inline">{$_('button.trackAttendance')}</span>
            </a>
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<!-- Recent Achievements Section -->
<section>
  <RecentAchievements initial={data.recentAchievements} />
</section>

<style>
  .training-time {
    flex: none;
    width: 3.25rem;
    display: flex;
    flex-direction: column;
    line-height: 1.25;
    font-variant-numeric: tabular-nums;
  }
</style>
