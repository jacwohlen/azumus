<script lang="ts">
  import { trainerIcon } from '#lib/trainerIcon.ts';
  import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
  import Fa from 'svelte-fa';
  import {
    faCircleCheck,
    faCircleQuestion,
    faEllipsisVertical,
    faTriangleExclamation
  } from '@fortawesome/free-solid-svg-icons';
  import dayjs from 'dayjs';
  import Labels from './Labels.svelte';
  import ParticipantFrequency from './ParticipantFrequency.svelte';
  import BeltStrip from '#lib/components/BeltStrip.svelte';
  import MedalTally from '#lib/components/MedalTally.svelte';
  import { beltRingColor } from '#lib/gradeUtils.ts';
  import { trialProgress } from '#lib/trialUtils.ts';
  import { statusChip } from '#lib/memberStatus.ts';
  import { clubConfig } from '#lib/clubConfig.ts';
  import { _ } from 'svelte-i18n';

  import type { ChecklistTrial, MMember } from './types';
  import type { MedalCounts, MemberSectionGrade, TrainerRole } from '#lib/models.ts';

  let {
    member,
    badgeEmoji,
    grade,
    medals,
    trialAttendedCount,
    trial,
    date,
    onchange,
    onremove,
    readonly = false
  }: {
    member: MMember;
    badgeEmoji?: string;
    grade?: MemberSectionGrade;
    medals?: MedalCounts;
    /** Attended trial sessions, only set for trial members ("probetraining" label) */
    trialAttendedCount?: number;
    /** Set while the member is in the trial (status new or assigned) */
    trial?: ChecklistTrial;
    /** The checklist's date (YYYY-MM-DD) */
    date?: string;
    onchange?: (data: { member: MMember; checked: boolean; trainerRole: TrainerRole }) => void;
    onremove?: (data: { member: MMember }) => void;
    /** Viewers see attendance but cannot change it */
    readonly?: boolean;
  } = $props();

  let ringColor = $derived(grade ? beltRingColor(grade.beltColor, grade.beltColor2) : null);
  // Trial candidates, non-members and people who left get a chip; active members none
  let status = $derived(statusChip(member.membership_status));
  let needsMembership = $derived(
    trialAttendedCount !== undefined &&
      trialProgress(trialAttendedCount, clubConfig.trialSessionThreshold) === 'convert'
  );
  // A candidate yet to come for the first time: from when, and whether they confirmed
  let firstTrial = $derived(
    trial?.status === 'assigned' && !trialAttendedCount
      ? {
          later: !!(trial.startDate && date && trial.startDate > date),
          startDate: trial.startDate,
          confirmedAt: trial.confirmedAt
        }
      : null
  );
  let tally = $derived(
    medals
      ? {
          gold: Number(medals.gold),
          silver: Number(medals.silver),
          bronze: Number(medals.bronze),
          total: Number(medals.gold) + Number(medals.silver) + Number(medals.bronze)
        }
      : null
  );

  let menuOpen = $state(false);
  let menuStyle = $state('');
  let btnEl: HTMLButtonElement | undefined = $state();
  let menuEl: HTMLElement | undefined = $state();
  let showRemoveConfirm = $state(false);

  function toggleMenu() {
    if (menuOpen || !btnEl) {
      menuOpen = false;
      return;
    }
    const rect = btnEl.getBoundingClientRect();
    const menuWidth = 224;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow < 240 ? rect.top : rect.bottom + 4;
    const transformY = spaceBelow < 240 ? 'translateY(-100%)' : '';
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    menuStyle = `position:fixed;top:${top}px;left:${left}px;z-index:9999;${
      transformY ? `transform:${transformY};` : ''
    }`;
    menuOpen = true;
  }

  function closeMenu() {
    menuOpen = false;
  }

  // Attach global dismiss listeners only while this row's menu is open
  // instead of registering a window listener per participant row.
  $effect(() => {
    if (!menuOpen) return;
    function onWindowClick(e: MouseEvent) {
      const target = e.target as Node;
      if (btnEl?.contains(target) || menuEl?.contains(target)) return;
      menuOpen = false;
    }
    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        menuOpen = false;
        btnEl?.focus();
      }
    }
    function onScroll() {
      menuOpen = false;
    }
    window.addEventListener('click', onWindowClick);
    window.addEventListener('keydown', onKeydown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('click', onWindowClick);
      window.removeEventListener('keydown', onKeydown);
      window.removeEventListener('scroll', onScroll, true);
    };
  });

  function change() {
    onchange?.({ member, checked: !member.isPresent, trainerRole: 'attendee' });
  }

  function onRowClick(e: MouseEvent) {
    if (readonly) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, nav')) return;
    change();
  }

  function triggerConfirm(): void {
    closeMenu();
    showRemoveConfirm = true;
  }

  function handleRemoveResponse(confirmed: boolean) {
    showRemoveConfirm = false;
    if (confirmed) {
      onremove?.({ member });
    }
  }

  function setTrainerRole(role: TrainerRole): void {
    closeMenu();
    onchange?.({ member, checked: true, trainerRole: role });
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<li class="list-item {readonly ? '' : 'cursor-pointer'}" onclick={onRowClick}>
  {#if member}
    <input
      class="checkbox"
      type="checkbox"
      value={member.id}
      checked={member.isPresent}
      aria-label="{member.lastname} {member.firstname}"
      onchange={change}
      disabled={readonly}
    />
    <div
      class="relative inline-block flex-shrink-0 rounded-full"
      style:box-shadow={ringColor
        ? `0 0 0 2px var(--color-surface-50-950), 0 0 0 4px ${ringColor}`
        : undefined}
      title={grade ? `${grade.grade} ${grade.section}` : undefined}
    >
      {#if member.trainerRole === 'main_trainer'}
        <span
          class="absolute -bottom-0 -right-0 z-10 bg-primary-600-400 rounded-full w-4 h-4 flex items-center justify-center"
        >
          <img class="w-2.5" src={trainerIcon} alt={$_('page.stats.mainTrainer')} />
        </span>
      {:else if member.trainerRole === 'assistant'}
        <span
          class="absolute -bottom-0 -right-0 z-10 bg-primary-600-400 text-white text-[10px] font-bold w-4 h-4 flex items-center justify-center rounded-full"
        >
          A
        </span>
      {/if}
      {#if member.img}
        <img
          src={member.img}
          alt="{member.lastname} {member.firstname}"
          loading="lazy"
          decoding="async"
          width="40"
          height="40"
          class="size-10 rounded-full object-cover"
        />
      {:else}
        <div class="avatar-initials">
          {member.lastname.charAt(0)}{member.firstname.charAt(0)}
        </div>
      {/if}
    </div>
    <span class="list-item-content">
      <dt class="truncate">
        {member.lastname}
        {member.firstname}{#if badgeEmoji}<span
            class="ml-1 inline-block text-base leading-none align-middle">{badgeEmoji}</span
          >{/if}
      </dt>
      <dd class="flex items-center gap-2 flex-wrap">
        <ParticipantFrequency streak={member.streak} isPresent={member.isPresent} />
        {#if grade}
          <span class="inline-flex items-center gap-1 text-xs text-surface-600-400">
            <BeltStrip
              color={grade.beltColor}
              color2={grade.beltColor2}
              stripes={grade.stripes}
              size="sm"
            />
            {grade.grade}
          </span>
        {/if}
        {#if tally && tally.total > 0}
          <MedalTally {tally} compact />
        {/if}
        {#if needsMembership}
          <span
            class="chip preset-filled-warning-500 gap-1 text-xs px-1.5 py-0.5"
            title={$_('page.probetraining.convertHint')}
          >
            <Fa icon={faTriangleExclamation} size="xs" />
            {$_('page.probetraining.tab.convert')} · {trialAttendedCount}×
          </span>
        {/if}
        {#if firstTrial}
          {#if firstTrial.later && firstTrial.startDate}
            <span class="chip preset-tonal-surface text-xs px-1.5 py-0.5">
              {$_('page.trainings.trialFrom', {
                values: { date: dayjs(firstTrial.startDate).format('DD.MM.') }
              })}
            </span>
          {:else if firstTrial.confirmedAt}
            <span
              class="chip preset-tonal-success gap-1 text-xs px-1.5 py-0.5"
              title={$_('page.probetraining.confirmation.confirmedOn', {
                values: { date: dayjs(firstTrial.confirmedAt).format('DD.MM.YYYY') }
              })}
            >
              <Fa icon={faCircleCheck} size="xs" />
              {$_('page.probetraining.confirmation.confirmed')}
            </span>
          {:else}
            <span
              class="chip preset-tonal-warning gap-1 text-xs px-1.5 py-0.5"
              title={$_('page.probetraining.confirmation.openHint')}
            >
              <Fa icon={faCircleQuestion} size="xs" />
              {$_('page.probetraining.confirmation.open')}
            </span>
          {/if}
        {/if}
        {#if status}
          <span class="chip preset-tonal-surface text-xs mr-1 px-1.5 py-0.5"
            >{$_(`page.members.status.${status}`)}</span
          >
        {/if}
        <Labels labels={member.labels ? member.labels : []} />
      </dd>
    </span>
    <div class="justify-self-end flex-shrink-0">
      <button
        type="button"
        class="btn"
        bind:this={btnEl}
        onclick={(e) => {
          e.stopPropagation();
          toggleMenu();
        }}
        title={$_('page.members.moreActions')}
        aria-label={$_('page.members.moreActions')}
        aria-expanded={menuOpen}
      >
        <Fa icon={faEllipsisVertical} />
      </button>
      {#if menuOpen}
        <nav
          bind:this={menuEl}
          class="card p-2 w-56 shadow-xl bg-surface-50-950 border border-surface-300-700"
          style={menuStyle}
        >
          <ul class="list-none m-0 p-0">
            <li>
              <a
                href={'/dashboard/members/' + member.id}
                class="btn w-full text-left justify-start"
                onclick={closeMenu}
              >
                {$_('components.ParticipantCard.View')}
              </a>
            </li>
            {#if !readonly}
              <li class="border-t border-surface-300-700 pt-1 mt-1">
                <button
                  type="button"
                  class="btn w-full text-left justify-start {member.isPresent &&
                  member.trainerRole === 'attendee'
                    ? 'preset-tonal-primary'
                    : ''}"
                  onclick={() => setTrainerRole('attendee')}
                >
                  {$_('components.ParticipantCard.SetAsAttendee')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  class="btn w-full text-left justify-start gap-2 {member.isPresent &&
                  member.trainerRole === 'main_trainer'
                    ? 'preset-tonal-primary'
                    : ''}"
                  onclick={() => setTrainerRole('main_trainer')}
                >
                  <img class="w-4 flex-shrink-0" src={trainerIcon} alt="" />
                  {$_('components.ParticipantCard.SetAsMainTrainer')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  class="btn w-full text-left justify-start gap-2 {member.isPresent &&
                  member.trainerRole === 'assistant'
                    ? 'preset-tonal-primary'
                    : ''}"
                  onclick={() => setTrainerRole('assistant')}
                >
                  <span class="w-4 flex-shrink-0 text-center font-bold text-surface-600-400">A</span
                  >
                  {$_('components.ParticipantCard.SetAsAssistant')}
                </button>
              </li>
              <li class="border-t border-surface-300-700 pt-1 mt-1">
                <button
                  type="button"
                  class="btn w-full text-left justify-start text-error-600-400"
                  onclick={triggerConfirm}
                >
                  {$_('components.ParticipantCard.Remove')}
                </button>
              </li>
            {/if}
          </ul>
        </nav>
      {/if}
    </div>

    {#if showRemoveConfirm}
      <ConfirmDialog
        title={$_('button.remove')}
        message={$_(
          trial ? 'page.trainings.removeTrialConfirm' : 'page.trainings.removeParticipantConfirm',
          { values: { name: `${member.lastname} ${member.firstname}` } }
        )}
        confirmLabel={$_('button.remove')}
        oncancel={() => handleRemoveResponse(false)}
        onconfirm={() => handleRemoveResponse(true)}
      />
    {/if}
  {:else}
    {$_('page.trainings.memberNotFound')}
  {/if}
</li>
