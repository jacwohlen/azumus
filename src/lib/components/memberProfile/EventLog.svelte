<script lang="ts">
  import { trainerIcon } from '#lib/trainerIcon.ts';
  import Fa from 'svelte-fa';
  import { faCalendarDays, faChevronRight } from '@fortawesome/free-solid-svg-icons';
  import { _ } from 'svelte-i18n';
  import { displayConfig } from '#lib/appSettings.ts';
  import { eventHistory, formatEventDates, type AttendedEvent } from '#lib/eventUtils.ts';

  // The events a member attended in the year shown by MemberLogs, as
  // participant or coach (with the days each coaching counts, a half day
  // 0.5), next to the training history. Styled like the training history
  // and the event check-in (judo icon for coaches, counts as chips).
  let {
    events,
    year,
    linkToEvent = true
  }: { events: Promise<AttendedEvent[]>; year: number; linkToEvent?: boolean } = $props();
  let currentItem = $state(displayConfig.attendanceLogPageSize);

  $effect(() => {
    void events;
    currentItem = displayConfig.attendanceLogPageSize;
  });

  function history(entries: AttendedEvent[]) {
    return eventHistory(entries, `${year}-01-01`, `${year}-12-31`);
  }

  function coachingDays(list: ReturnType<typeof history>): string {
    const sum = list.reduce((s, e) => s + e.value, 0);
    return Number.isInteger(sum) ? String(sum) : sum.toFixed(1);
  }
</script>

{#snippet row(entry: ReturnType<typeof history>[number])}
  <div class="flex-auto truncate">
    <div class="font-semibold">{formatEventDates(entry.event)}</div>
    <div class="text-sm text-surface-600-400 truncate">{entry.event.title}</div>
  </div>
  {#if entry.isCoach}
    <span class="chip preset-tonal-success text-sm flex-none" title={$_('page.events.coach')}>
      <img class="inline-block w-3.5" src={trainerIcon} alt={$_('page.events.coach')} />
      <span>
        {$_(
          entry.coachDay === 'half'
            ? 'page.members.eventsHistory.halfDays'
            : 'page.members.eventsHistory.fullDays',
          { values: { days: entry.days } }
        )}
      </span>
    </span>
  {/if}
  {#if entry.event.section}
    <span class="chip preset-tonal-secondary text-sm">{entry.event.section}</span>
  {/if}
{/snippet}

<div class="flex flex-wrap items-center gap-2 mb-3">
  <h3 class="mr-auto mb-0!">{$_('page.members.eventsHistory.title')}</h3>
  {#await events then entries}
    {@const list = history(entries)}
    {#if list.length > 0}
      <span
        class="chip bg-surface-100-900 text-surface-900-50"
        title={$_('page.members.eventsHistory.count')}
      >
        <Fa icon={faCalendarDays} size="sm" />
        <span class="tabular-nums">{list.length}</span>
      </span>
      {#if list.some((e) => e.isCoach)}
        <span
          class="chip bg-surface-100-900 text-surface-900-50"
          title={$_('page.members.eventsHistory.coachingDays')}
        >
          <img
            class="inline-block w-3.5"
            src={trainerIcon}
            alt={$_('page.members.eventsHistory.coachingDays')}
          />
          <span class="tabular-nums">{coachingDays(list)}</span>
        </span>
      {/if}
    {/if}
  {:catch}
    <!-- shown below -->
  {/await}
</div>
{#await events}
  <div class="space-y-2">
    <div class="placeholder animate-pulse"></div>
    <div class="placeholder animate-pulse"></div>
  </div>
{:then entries}
  {@const list = history(entries)}
  <ul class="flex flex-col">
    {#each list.slice(0, currentItem) as entry (`${entry.event.id}`)}
      <li>
        {#if linkToEvent}
          <a href="/dashboard/events/{entry.event.id}" class="list-item list-item-link">
            {@render row(entry)}
            <Fa icon={faChevronRight} class="text-surface-400-600 flex-none" />
          </a>
        {:else}
          <div class="list-item">
            {@render row(entry)}
          </div>
        {/if}
      </li>
    {:else}
      <span class="flex justify-center text-surface-600-400 py-4">
        {$_('page.members.eventsHistory.noItems')}
      </span>
    {/each}
  </ul>
  {#if currentItem < list.length}
    <span class="flex justify-center mt-3">
      <button
        type="button"
        class="btn preset-tonal-primary"
        onclick={() => (currentItem = currentItem + displayConfig.attendanceLogPageSize)}
      >
        {$_('button.loadMore')}
      </button>
    </span>
  {/if}
{:catch}
  <p class="text-sm text-error-600-400">{$_('page.stats.loadError')}</p>
{/await}
