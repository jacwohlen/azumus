<script lang="ts">
  import Fa from 'svelte-fa';
  import {
    faArrowLeft,
    faCalendarCheck,
    faPeopleGroup,
    faUsers
  } from '@fortawesome/free-solid-svg-icons';
  import { _, locale } from 'svelte-i18n';
  import dayjs from 'dayjs';
  import { goto } from '$app/navigation';
  import PillToggle from '#lib/components/PillToggle.svelte';
  import { trainerIcon } from '#lib/trainerIcon.ts';
  import { DEFAULT_ATTENDANCE_PERIOD } from '#lib/trainingAttendance.ts';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let overview = $derived(data.overview);
  let currentYear = new Date().getFullYear();

  function formatDate(date: string) {
    return dayjs(date).format('DD.MM.YYYY');
  }

  function formatNumber(value: number) {
    return new Intl.NumberFormat($locale ?? 'de', { maximumFractionDigits: 1 }).format(value);
  }

  function selectPeriod(period: string) {
    const query = period === DEFAULT_ATTENDANCE_PERIOD ? '' : `?period=${period}`;
    goto(`/dashboard/trainings/${data.id}/attendance${query}`, {
      replace: true
    });
  }

  let tiles = $derived([
    {
      icon: faCalendarCheck,
      label: $_('page.trainings.overview.sessions'),
      value: overview.sessions
    },
    { icon: faPeopleGroup, label: $_('page.trainings.overview.average'), value: overview.average },
    { icon: faUsers, label: $_('page.trainings.overview.persons'), value: overview.persons }
  ]);
</script>

<div class="page-header-back">
  <a
    href="/dashboard/trainings/{data.id}"
    class="btn preset-tonal-surface flex-shrink-0"
    title={$_('page.trainings.backToTraining')}
    aria-label={$_('page.trainings.backToTraining')}
  >
    <Fa icon={faArrowLeft} />
  </a>
  <div class="flex-1 min-w-0">
    <h1 class="truncate mb-0!">{$_('page.trainings.overview.title')}</h1>
    <p class="text-sm text-surface-600-400 truncate">{data.title}</p>
  </div>
</div>

<div class="flex flex-wrap items-center justify-between gap-3 mb-4">
  <PillToggle
    name="period"
    label={$_('page.trainings.overview.period')}
    value={data.period}
    options={[
      { value: '3m', label: $_('page.trainings.overview.period3m') },
      { value: '12m', label: $_('page.trainings.overview.period12m') },
      { value: 'year', label: String(currentYear) },
      { value: 'all', label: $_('page.trainings.overview.periodAll') }
    ]}
    onchange={selectPeriod}
  />
  <span class="text-sm text-surface-600-400">
    {data.from
      ? $_('page.trainings.overview.since', { values: { date: formatDate(data.from) } })
      : $_('page.trainings.overview.sinceStart')}
  </span>
</div>

<section class="grid grid-cols-3 gap-2 mb-6">
  {#each tiles as tile (tile.label)}
    <div class="card border border-surface-200-800 p-3 flex items-center gap-3 min-w-0">
      <div class="entity-badge text-primary-600-400 max-sm:hidden!"><Fa icon={tile.icon} /></div>
      <div class="min-w-0">
        <div class="text-2xl font-bold leading-tight tabular-nums">{formatNumber(tile.value)}</div>
        <div class="text-xs leading-tight text-surface-600-400 hyphens-auto break-words">
          {tile.label}
        </div>
      </div>
    </div>
  {/each}
</section>

{#if overview.sessions === 0}
  <p class="empty-state">{$_('page.trainings.overview.empty')}</p>
{:else}
  <ol class="flex flex-col gap-1">
    {#each overview.rows as row (row.id)}
      <li>
        <a
          href="/dashboard/members/{row.id}"
          class="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] sm:grid-cols-[2rem_minmax(0,16rem)_1fr_4rem] items-center gap-x-3 gap-y-1 py-2 px-2 -mx-2 rounded hover:bg-surface-100-900 transition-colors {row.attended ===
          0
            ? 'opacity-60'
            : ''}"
        >
          <span class="col-start-1 row-start-1 text-right text-sm text-surface-600-400 tabular-nums"
            >{row.rank}</span
          >
          <span class="col-start-2 row-start-1 min-w-0">
            <span class="block truncate font-medium">{row.firstname} {row.lastname}</span>
            <span class="flex flex-wrap items-center gap-x-2 text-xs text-surface-600-400">
              {#if row.lastDate}
                <span>
                  {$_('page.trainings.overview.lastDate', {
                    values: { date: formatDate(row.lastDate) }
                  })}
                </span>
              {:else}
                <span>{$_('page.trainings.overview.never')}</span>
              {/if}
              {#if row.asTrainer > 0}
                <span class="inline-flex items-center gap-0.5">
                  <img class="inline-block w-3" src={trainerIcon} alt="" />
                  {$_('page.trainings.overview.asTrainer', { values: { count: row.asTrainer } })}
                </span>
              {/if}
              {#if !row.onList}
                <span title={$_('page.trainings.overview.notOnListHint')}>
                  · {$_('page.trainings.overview.notOnList')}
                </span>
              {/if}
            </span>
          </span>
          <span
            class="col-start-2 col-span-2 row-start-2 sm:col-start-3 sm:col-span-1 sm:row-start-1 h-2.5 rounded-sm bg-surface-200-800 overflow-hidden"
            aria-hidden="true"
          >
            <span class="block h-full rounded-sm bg-primary-500" style:width="{row.share * 100}%"
            ></span>
          </span>
          <span
            class="col-start-3 row-start-1 sm:col-start-4 text-right tabular-nums"
            title={$_('page.trainings.overview.share', {
              values: { attended: row.attended, sessions: overview.sessions }
            })}
          >
            <span class="font-semibold">{row.attended}</span><span
              class="text-xs text-surface-600-400">/{overview.sessions}</span
            >
            <span class="block text-xs text-surface-600-400">{Math.round(row.share * 100)} %</span>
          </span>
        </a>
      </li>
    {/each}
  </ol>
{/if}
