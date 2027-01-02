<script lang="ts">
  import Fa from 'svelte-fa';
  import {
    faArrowLeft,
    faCalendarCheck,
    faChevronLeft,
    faChevronRight,
    faPeopleGroup,
    faUsers
  } from '@fortawesome/free-solid-svg-icons';
  import { _, locale } from 'svelte-i18n';
  import dayjs from 'dayjs';
  import { goto } from '$app/navigation';
  import PillToggle from '#lib/components/PillToggle.svelte';
  import { trainerIcon } from '#lib/trainerIcon.ts';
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

  /** The page for a year (the current one without a query) or for all check-ins */
  function href(year: number | null) {
    const base = `/dashboard/trainings/${data.id}/attendance`;
    if (year === null) return `${base}?year=all`;
    return year === currentYear ? base : `${base}?year=${year}`;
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

<div class="flex flex-wrap items-center gap-2 mb-4 sm:justify-end">
  {#if data.year !== null}
    <div class="flex items-center">
      <a
        href={href(data.year - 1)}
        class="btn-icon preset-tonal-surface"
        aria-label="{$_('button.year')} -1"
        data-sveltekit-replacestate
      >
        <Fa icon={faChevronLeft} />
      </a>
      <span class="w-14 text-center font-semibold tabular-nums">{data.year}</span>
      {#if data.year >= currentYear}
        <button class="btn-icon preset-tonal-surface" aria-label="{$_('button.year')} +1" disabled>
          <Fa icon={faChevronRight} />
        </button>
      {:else}
        <a
          href={href(data.year + 1)}
          class="btn-icon preset-tonal-surface"
          aria-label="{$_('button.year')} +1"
          data-sveltekit-replacestate
        >
          <Fa icon={faChevronRight} />
        </a>
      {/if}
    </div>
  {/if}
  <PillToggle
    name="period"
    label={$_('page.trainings.overview.period')}
    value={data.year === null ? 'all' : 'year'}
    options={[
      { value: 'year', label: $_('button.year') },
      { value: 'all', label: $_('page.trainings.overview.periodAll') }
    ]}
    onchange={(v) => goto(href(v === 'all' ? null : currentYear), { replace: true })}
  />
</div>

<section class="grid grid-cols-3 gap-2 mb-4">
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
  <section class="card border border-surface-200-800 px-2 py-1">
    <ol class="divide-y divide-surface-200-800">
      {#each overview.rows as row (row.id)}
        <li>
          <a
            href="/dashboard/members/{row.id}"
            class="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] sm:grid-cols-[2rem_minmax(0,16rem)_1fr_4rem] items-center gap-x-3 gap-y-1 py-2 px-2 rounded hover:bg-surface-100-900 transition-colors {row.attended ===
            0
              ? 'opacity-60'
              : ''}"
          >
            <span
              class="col-start-1 row-start-1 text-right font-semibold tabular-nums text-surface-600-400"
            >
              {#if row.rank <= 3 && row.attended > 0}{['🥇', '🥈', '🥉'][
                  row.rank - 1
                ]}{:else}{row.rank}{/if}
            </span>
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
                  <span>
                    {$_(
                      data.year === null
                        ? 'page.trainings.overview.neverAll'
                        : 'page.trainings.overview.never'
                    )}
                  </span>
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
              <span class="block text-xs text-surface-600-400">{Math.round(row.share * 100)} %</span
              >
            </span>
          </a>
        </li>
      {/each}
    </ol>
  </section>
{/if}
