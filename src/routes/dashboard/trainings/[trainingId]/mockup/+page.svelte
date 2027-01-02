<script lang="ts">
  // MOCKUP ONLY – not for commit
  import MoreMenu from '#lib/components/MoreMenu.svelte';
  import PillToggle from '#lib/components/PillToggle.svelte';
  import { trainerIcon } from '#lib/trainerIcon.ts';
  import Fa from 'svelte-fa';
  import {
    faClock,
    faUsers,
    faClipboardCheck,
    faArrowLeft,
    faEdit,
    faUserTie,
    faChartColumn,
    faChevronRight,
    faCalendarDays,
    faChildReaching,
    faBan,
    faBookOpen,
    faExclamationTriangle,
    faCalendarCheck,
    faChartLine
  } from '@fortawesome/free-solid-svg-icons';
  import dayjs from 'dayjs';
  import utils from '#lib/utils.ts';
  let { data } = $props();
  let tab = $state('dates');
  const wd = (s: string) => dayjs(s).format('dd');
  const recent = data.logs.slice(0, 10);
  const avg = recent.length
    ? Math.round(recent.reduce((a, l) => a + l.count, 0) / recent.length)
    : 0;
  const last = data.logs[0]?.date;
  const bars = data.logs.slice(0, 26).reverse();
  const max = Math.max(1, ...bars.map((b) => b.count));
  const sess = new Map(data.sessions.map((s) => [s.date, s]));
  const brk = (date: string) => data.breaks.find((b) => b.date_from <= date && date <= b.date_to);
  // upcoming dates: next 4 weekdays
  const next: string[] = [];
  let day = dayjs(data.today);
  while (next.length < 4) {
    if (
      day.format('dddd').toLowerCase() ===
        dayjs().day(utils.weekdayToNumber(data.weekday)).format('dddd').toLowerCase() &&
      day.format('YYYY-MM-DD') > (last ?? '')
    )
      next.push(day.format('YYYY-MM-DD'));
    day = day.add(1, 'day');
  }
  const checkinDate = utils
    .getMostRecentDateByWeekday(utils.weekdayToNumber(data.weekday))
    .format('YYYY-MM-DD');
  const people = [...data.people]
    .filter((p) => p.members)
    .sort((a, b) => a.members.lastname.localeCompare(b.members.lastname));
  const byYear = Object.entries(
    Object.groupBy(data.logs.slice(0, 14), (l) => l.date.slice(0, 4))
  ).sort((a, b) => b[0].localeCompare(a[0]));
</script>

<div class="page-header-back">
  <a href="/dashboard/trainings" class="btn preset-tonal-surface flex-shrink-0"
    ><Fa icon={faArrowLeft} /></a
  >
  <h1 class="flex-1 min-w-0 truncate">{data.title}</h1>
  <div class="flex gap-2 flex-shrink-0">
    <a href="#a" class="btn preset-tonal-surface"><Fa icon={faEdit} /></a>
    <MoreMenu>{#snippet items()}<span></span>{/snippet}</MoreMenu>
  </div>
</div>

<!-- 1: metadata like events/exams: meta-item, main trainer as link -->
<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-surface-600-400 mb-4">
  <span class="meta-item"
    ><Fa icon={faCalendarDays} size="sm" />{data.weekday === 'Tuesday'
      ? 'Dienstag'
      : data.weekday}</span
  >
  <span class="meta-item"><Fa icon={faClock} size="sm" />{data.dateFrom} – {data.dateTo}</span>
  <span class="meta-item"><Fa icon={faUsers} size="sm" />{data.section}</span>
  <span class="meta-item"><Fa icon={faChildReaching} size="sm" />ab 16 Jahren</span>
  {#if data.mainTrainer}
    <a class="meta-item anchor" href="/dashboard/members/{data.mainTrainer.id}"
      ><Fa icon={faUserTie} size="sm" />{data.mainTrainer.firstname} {data.mainTrainer.lastname}</a
    >
  {/if}
</div>

<!-- 2: primary action names the date -->
<a
  class="btn preset-filled-primary-500 w-full mb-4"
  href="/dashboard/trainings/{data.id}/{checkinDate}"
>
  <Fa icon={faClipboardCheck} /><span
    >Anwesenheit erfassen · {wd(checkinDate)}. {dayjs(checkinDate).format('DD.MM.')}</span
  >
</a>

<!-- 3: stat tiles like the attendance overview / exams -->
<section class="grid grid-cols-3 gap-2 mb-4">
  {#each [{ icon: faUsers, v: people.length, l: 'auf der Liste' }, { icon: faChartLine, v: avg, l: 'Ø letzte 10 Trainings' }, { icon: faCalendarCheck, v: last ? dayjs(last).format('DD.MM.') : '–', l: 'zuletzt erfasst' }] as t (t.l)}
    <div class="card border border-surface-200-800 p-3 flex items-center gap-3 min-w-0">
      <div class="entity-badge text-primary-600-400 max-sm:hidden!"><Fa icon={t.icon} /></div>
      <div class="min-w-0">
        <div class="text-2xl font-bold leading-tight tabular-nums">{t.v}</div>
        <div class="text-xs leading-tight text-surface-600-400">{t.l}</div>
      </div>
    </div>
  {/each}
</section>

<!-- 4: trend + link to "Wer kam wie oft" as one card -->
<a
  href="/dashboard/trainings/{data.id}/attendance"
  class="card border border-surface-200-800 p-3 mb-6 flex items-end gap-3 hover:bg-surface-100-900 transition-colors"
>
  <div class="flex-1 min-w-0">
    <div class="flex items-center gap-2 text-sm font-semibold mb-2">
      <Fa icon={faChartColumn} class="text-primary-600-400" />Wer kam wie oft
    </div>
    <div class="flex items-end gap-[3px] h-12" aria-hidden="true">
      {#each bars as b (b.date)}<span
          class="flex-1 rounded-t-sm"
          style="background: var(--color-primary-500); opacity: .75; height: {(Number(b.count) /
            max) *
            100}%"
        ></span>{/each}
    </div>
    <div class="text-xs text-surface-600-400 mt-1">
      Teilnehmende der letzten {bars.length} Trainings
    </div>
  </div>
  <Fa icon={faChevronRight} class="text-surface-400-600 flex-none mb-6" />
</a>

<!-- 5: one view switch (PillToggle) instead of a bare list -->
<div class="mb-3">
  <PillToggle
    name="view"
    label="Ansicht"
    value={tab}
    options={[
      { value: 'dates', label: 'Termine' },
      { value: 'people', label: 'Teilnehmerliste', count: people.length }
    ]}
    onchange={(v) => (tab = v)}
  />
</div>

{#if tab === 'dates'}
  <!-- 6: upcoming dates from the training plan -->
  <h3 class="mb-2!">Nächste Termine</h3>
  <section class="card border border-surface-200-800 px-2 py-1 mb-6">
    <ol class="divide-y divide-surface-200-800">
      {#each next as date (date)}
        {@const s = sess.get(date)}{@const b = brk(date)}{@const off =
          s?.cancelled ?? b?.cancels_training ?? false}
        <li class="flex items-center gap-3 py-2 px-2 {off ? 'opacity-60' : ''}">
          <div class="text-center flex-none w-14">
            <p class="text-xs text-surface-600-400 uppercase">{wd(date)}</p>
            <p class="font-bold text-sm">{dayjs(date).format('DD.MM.')}</p>
          </div>
          <div class="flex-1 min-w-0 text-sm">
            {#if off}<span class="chip preset-tonal-warning text-xs"
                ><Fa icon={faBan} size="xs" />Fällt aus{b ? ` · ${b.title}` : ''}</span
              >
            {:else}
              <p class="truncate font-medium">{s?.topic ?? 'Thema offen'}</p>
              <p class="truncate text-xs text-surface-600-400">
                {s?.trainer ? `${s.trainer.firstname} ${s.trainer.lastname}` : 'Trainer offen'}
              </p>
            {/if}
          </div>
          <Fa icon={faChevronRight} class="text-surface-400-600 flex-none" />
        </li>
      {/each}
    </ol>
  </section>

  <!-- 7: past dates: who led and what, warning only when really missing -->
  <h3 class="mb-2!">Vergangene Trainings</h3>
  {#each byYear as [year, logs] (year)}
    <p class="text-xs font-semibold text-surface-600-400 uppercase mt-2 mb-1">{year}</p>
    <section class="card border border-surface-200-800 px-2 py-1 mb-3">
      <ol class="divide-y divide-surface-200-800">
        {#each logs ?? [] as l (l.date)}
          {@const s = sess.get(l.date)}
          <li>
            <a
              href="/dashboard/trainings/{data.id}/{l.date}"
              class="flex items-center gap-3 py-2 px-2 rounded hover:bg-surface-100-900"
            >
              <div class="text-center flex-none w-14">
                <p class="text-xs text-surface-600-400 uppercase">{wd(l.date)}</p>
                <p class="font-bold text-sm">{dayjs(l.date).format('DD.MM.')}</p>
              </div>
              <div class="flex-1 min-w-0 text-sm">
                <p class="truncate font-medium">{s?.topic ?? '–'}</p>
                <p class="truncate text-xs text-surface-600-400 flex items-center gap-1">
                  {#if l.totalTrainerCount > 0}<img
                      class="inline-block w-3"
                      src={trainerIcon}
                      alt=""
                    />{s?.trainer
                      ? `${s.trainer.firstname} ${s.trainer.lastname}`
                      : `${l.totalTrainerCount} Trainer`}{:else}<span class="text-warning-700-300"
                      ><Fa icon={faExclamationTriangle} size="xs" class="inline" /> kein Trainer erfasst</span
                    >{/if}
                  {#if l.hasLessonPlan}<span title="Lektionsplan"
                      >· <Fa icon={faBookOpen} size="xs" class="inline" /></span
                    >{/if}
                </p>
              </div>
              <span class="tabular-nums text-right flex-none"
                ><span class="font-semibold">{l.count}</span><span
                  class="block text-xs text-surface-600-400">da</span
                ></span
              >
              <Fa icon={faChevronRight} class="text-surface-400-600 flex-none" />
            </a>
          </li>
        {/each}
      </ol>
    </section>
  {/each}
  <button class="btn preset-tonal-surface w-full mt-2">Ältere anzeigen</button>
{:else}
  <section class="card border border-surface-200-800 px-2 py-1">
    <ol class="divide-y divide-surface-200-800">
      {#each people as p (p.memberId)}
        <li>
          <a
            href="/dashboard/members/{p.memberId}"
            class="flex items-center gap-3 py-2 px-2 rounded hover:bg-surface-100-900"
          >
            <span
              class="avatar w-9 h-9 rounded-full bg-surface-200-800 flex items-center justify-center text-xs font-bold flex-none"
              >{p.members.firstname[0]}{p.members.lastname[0]}</span
            >
            <span class="flex-1 min-w-0 truncate">{p.members.lastname} {p.members.firstname}</span>
            {#if p.trialStartDate}<span class="chip preset-tonal-tertiary text-xs"
                >Probetraining</span
              >{/if}
            <Fa icon={faChevronRight} class="text-surface-400-600 flex-none" />
          </a>
        </li>
      {/each}
    </ol>
  </section>
{/if}
