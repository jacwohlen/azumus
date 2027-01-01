<script lang="ts">
  import { trainerIcon } from '#lib/trainerIcon.ts';
  import type { PageData } from './$types';
  import type { MMember } from './types';
  import type { Badge, Member } from '#lib/models.ts';
  import type { TrainerRole } from '#lib/models.ts';
  import ParticipantCard from './ParticipantCard.svelte';
  import BadgeCelebration from '#lib/components/BadgeCelebration.svelte';
  import { compareChecklistMembers } from '#lib/trainingUtils.ts';
  import { matchesCheckinSearch } from '#lib/eventUtils.ts';
  import Fa from 'svelte-fa';
  import {
    faArrowLeft,
    faChevronLeft,
    faChevronRight,
    faExclamationTriangle,
    faClipboardList,
    faUsers,
    faUserCheck,
    faChalkboardTeacher,
    faCalendarWeek
  } from '@fortawesome/free-solid-svg-icons';
  import dayjs from 'dayjs';
  import { onMount } from 'svelte';
  import { goto, refreshAll, preloadData } from '$app/navigation';
  import CheckinSearch from '#lib/components/CheckinSearch.svelte';
  import { supabaseClient } from '#lib/supabase.ts';
  import { invalidateQueryCache } from '#lib/queryCache.ts';
  import { toaster } from '#lib/toast.ts';
  import { _ } from 'svelte-i18n';
  import { flip } from 'svelte/animate';
  import { quintInOut } from 'svelte/easing';
  import { isCancelled } from '#lib/trainingPlanUtils.ts';
  import AssistantButton from '#lib/components/assistant/AssistantButton.svelte';
  import { isAssistantRequested, takeAssistantRequest } from '#lib/assistant/autoOpen.ts';

  let { data }: { data: PageData } = $props();
  let searchterm = $state('');
  let animateList = $state(true);
  // Daten-Assistent: a lesson plan to read opens on its tab, once. The page
  // answers the request (LessonPlan mounts again on every tab switch).
  const lessonPlanRequested = isAssistantRequested('lesson_plan');
  let showLessonPlan = $state(lessonPlanRequested);
  let lessonPlanAutoOpen = $state(lessonPlanRequested);
  let showAssistant = $state(false);
  let celebrationBadges: Badge[] = $state([]);
  let celebrationMemberName = $state('');

  let filteredData: MMember[] = $state([]);
  let presentParticipants = $derived(filteredData.filter((p) => p.isPresent));
  let mainTrainers = $derived(presentParticipants.filter((p) => p.trainerRole === 'main_trainer'));
  let assistantTrainers = $derived(
    presentParticipants.filter((p) => p.trainerRole === 'assistant')
  );
  let hasMainTrainer = $derived(mainTrainers.length > 0);

  // Every word starts a last or first name, as on the event check-in
  const filterData = () => {
    const q = searchterm.trim();
    const list = q
      ? data.participants.filter((p) => matchesCheckinSearch({ ...p, attended: p.isPresent }, q))
      : [...data.participants];
    filteredData = list.sort(compareChecklistMembers);
  };

  function clearSearch() {
    searchterm = '';
    filterData();
  }

  // Keep filteredData in sync across week changes and browser Back/Forward, and
  // reset rollback tracking so an error on one date cannot revert to another.
  $effect(() => {
    void data.trainingId;
    void data.date;
    void data.participants;
    pendingChange.clear();
    confirmed.clear();
    filterData();
  });

  async function changePresence(detail: {
    member: MMember;
    checked: boolean;
    trainerRole: TrainerRole;
  }) {
    await _changePresence(detail.member, detail.checked, detail.trainerRole);
  }

  // Latest request per member, so a slow answer to an earlier click cannot
  // undo a later one, and the last state the database confirmed, to fall back
  // to when saving fails.
  const pendingChange = new Map<string, number>();
  const confirmed = new Map<string, { isPresent: boolean; trainerRole: TrainerRole }>();
  let changeCounter = 0;

  async function _changePresence(member: Member, checked: boolean, trainerRole: TrainerRole) {
    const participant = data.participants.find((m) => m.id === member.id);
    if (!participant) return;
    if (!confirmed.has(member.id)) {
      confirmed.set(member.id, {
        isPresent: participant.isPresent,
        trainerRole: participant.trainerRole
      });
    }

    // Show the change right away; the request runs in the background.
    participant.isPresent = checked;
    participant.trainerRole = trainerRole;
    clearSearch();

    const request = ++changeCounter;
    pendingChange.set(member.id, request);

    // One transaction: writes the log row and returns the badges the check-in
    // earned (awarded by triggers on logs).
    const { data: rows, error } = await supabaseClient.rpc('set_attendance', {
      p_date: data.date,
      p_training_id: parseInt(data.trainingId),
      p_member_id: parseInt(member.id),
      p_present: checked,
      p_trainer_role: trainerRole
    });

    if (pendingChange.get(member.id) !== request) return;
    pendingChange.delete(member.id);

    if (error) {
      console.error('Error saving attendance:', error);
      const last = confirmed.get(member.id)!;
      participant.isPresent = last.isPresent;
      participant.trainerRole = last.trainerRole;
      filterData();
      toaster.error({
        title: $_('page.trainings.attendanceSaveError', {
          values: { name: `${member.firstname} ${member.lastname}` }
        })
      });
      return;
    }
    confirmed.set(member.id, { isPresent: checked, trainerRole });
    invalidateQueryCache('stats:');

    const fresh = Array.isArray(rows) ? (rows as Badge[]) : [];
    if (fresh.length > 0) {
      invalidateQueryCache('club:topBadges');
      invalidateQueryCache('dashboard:achievements:');
      celebrationMemberName = `${member.firstname} ${member.lastname}`;
      celebrationBadges = fresh;
    }
  }

  async function addParticipant(detail: { member: Member | MMember }) {
    const listed = data.participants.find((p) => String(p.id) === String(detail.member.id));
    if (listed) {
      if (!listed.isPresent) _changePresence(listed, true, 'attendee');
      return;
    }
    const d = await supabaseClient
      .from('participants')
      .upsert({ trainingId: data.trainingId, memberId: detail.member.id })
      .select('members(*)')
      .single();

    if (d.error) {
      console.error('Adding participant failed:', d.error);
      toaster.error({ title: $_('page.trainings.attendanceSaveError') });
      return;
    }

    if (d.data?.members) {
      const newMember = { ...(d.data.members as unknown as MMember), streak: [], streakCount: 0 };
      data.participants.push(newMember);
    }
    _changePresence(detail.member, true, 'attendee');
    filterData();
  }

  /** In the trial right now: removing them reports a no-show (remove_trial_participant()). */
  function inTrial(id: string): boolean {
    const status = data.trialMap[id]?.status;
    return status === 'assigned' || status === 'new';
  }

  async function removeParticipant(detail: { member: MMember }) {
    if (inTrial(detail.member.id)) {
      const { data: status, error } = await supabaseClient.rpc('remove_trial_participant', {
        p_training_id: Number(data.trainingId),
        p_member_id: Number(detail.member.id)
      });
      if (error) {
        console.error('Removing trial candidate failed:', error);
        toaster.error({ title: $_('page.trainings.removeParticipantError') });
        return;
      }
      if (status === 'no_show') {
        toaster.success({
          title: $_('page.trainings.trialNoShowReported', {
            values: { name: `${detail.member.firstname} ${detail.member.lastname}` }
          })
        });
      }
    } else {
      const { error } = await supabaseClient
        .from('participants')
        .delete()
        .eq('trainingId', data.trainingId)
        .eq('memberId', detail.member.id);
      if (error) {
        console.error('Removing participant failed:', error);
        toaster.error({ title: $_('page.trainings.removeParticipantError') });
        return;
      }
    }
    const index = data.participants.findIndex((p) => p.id === detail.member.id);
    if (index > -1) {
      data.participants.splice(index, 1);
      filterData();
    }
  }

  function weekPath(offset: number): string {
    return dayjs(data.date, 'YYYY-MM-DD')
      .add(offset * 7, 'days')
      .format('YYYY-MM-DD');
  }

  // Start loading the neighbouring week while the pointer is on its button,
  // like links do (data-sveltekit-preload-data), so switching feels instant.
  function preloadWeek(offset: number) {
    preloadData(weekPath(offset));
  }

  async function nextWeek() {
    await goto(weekPath(1));
    filterData();
  }

  async function previousWeek() {
    await goto(weekPath(-1));
    filterData();
  }

  // Enter in the search: the first match changes its presence
  function toggleFirstMatch(): boolean {
    const first = filteredData[0];
    if (!first || !data.canWrite) return false;
    _changePresence(first, !first.isPresent, 'attendee');
    return true;
  }

  let planCancelled = $derived(data.plan ? isCancelled(data.plan.session, data.plan.break) : false);
  let planTrainer = $derived(data.plan?.session?.trainer);

  let formattedDate = $derived(dayjs(data.date, 'YYYY-MM-DD').format('DD. MMMM YYYY'));

  // Daten-Assistent: the training of this page, only when its id is the page's own
  let assistantTraining = $derived(
    Number.isInteger(Number(data.id)) && Number(data.id) === Number(data.trainingId)
      ? {
          id: Number(data.id),
          title: data.title,
          weekday: data.weekday ?? null,
          dateFrom: data.dateFrom ?? null
        }
      : null
  );

  onMount(() => {
    if (lessonPlanRequested) takeAssistantRequest('lesson_plan');
    if (data.canWrite && takeAssistantRequest('attendance')) showAssistant = true;
  });

  // A save that failed in part keeps the review open for the rest; what it
  // wrote shows once the dialog closes
  let assistantSavedSome = false;

  async function reloadAfterAssistant() {
    try {
      await refreshAll();
    } finally {
      filterData();
    }
  }

  // After a bulk import: reload the list, and close the review even if that fails
  async function assistantApplied() {
    assistantSavedSome = false;
    try {
      await reloadAfterAssistant();
    } finally {
      showAssistant = false;
    }
  }

  function closeAssistant() {
    showAssistant = false;
    if (!assistantSavedSome) return;
    assistantSavedSome = false;
    reloadAfterAssistant().catch((err) =>
      console.error('Error reloading after the attendance list:', err)
    );
  }
</script>

<!-- Header: back to the training + title -->
<div class="page-header-back">
  <a
    href="/dashboard/trainings/{data.trainingId}"
    class="btn preset-tonal-surface flex-shrink-0"
    title={$_('page.trainings.backToTraining')}
    aria-label={$_('page.trainings.backToTraining')}
  >
    <Fa icon={faArrowLeft} />
  </a>
  <h1 class="flex-1 min-w-0 truncate">{data.title}</h1>
</div>
<div class="flex flex-wrap items-center gap-2 mb-4 text-sm">
  <span class="chip preset-tonal-secondary">{data.section}</span>
  <span class="text-surface-600-400">{$_('weekday.' + data.weekday)} | {data.dateFrom}</span>
</div>

<!-- Date navigation -->
<div class="page-header">
  <button
    class="btn preset-tonal-surface"
    aria-label="{$_('button.week')} -1"
    onclick={previousWeek}
    onpointerenter={() => preloadWeek(-1)}
    ontouchstart={() => preloadWeek(-1)}
    onfocus={() => preloadWeek(-1)}
  >
    <Fa icon={faChevronLeft} />
    <span class="hidden sm:inline">{$_('button.week')}</span>
  </button>
  <h3>{formattedDate}</h3>
  <button
    class="btn preset-tonal-surface"
    aria-label="{$_('button.week')} +1"
    onclick={nextWeek}
    onpointerenter={() => preloadWeek(1)}
    ontouchstart={() => preloadWeek(1)}
    onfocus={() => preloadWeek(1)}
  >
    <span class="hidden sm:inline">{$_('button.week')}</span>
    <Fa icon={faChevronRight} />
  </button>
</div>

<!-- Trainingsplanung: the TK's plan for this date -->
{#if data.plan && (planCancelled || data.plan.session?.topic || data.plan.session?.trainer_id != null || data.plan.session?.notes)}
  <a
    href="/dashboard/training-plan?year={data.date.slice(0, 4)}"
    class="card border flex items-center gap-3 px-3 py-2.5 mb-4 transition-colors {planCancelled
      ? 'preset-tonal-warning border-warning-500/30'
      : 'border-surface-200-800 hover:bg-surface-100-900'}"
  >
    <div
      class="entity-badge {planCancelled
        ? 'bg-warning-500/20! text-warning-800-200'
        : 'text-primary-600-400'}"
    >
      <Fa icon={faCalendarWeek} size="lg" />
    </div>
    <div class="flex-1 min-w-0 text-sm">
      {#if planCancelled}
        <p class="font-semibold">
          {data.plan.session?.cancelled
            ? $_('page.trainingPlan.checkin.cancelled')
            : $_('page.trainingPlan.checkin.cancelledBreak', {
                values: { title: data.plan.break?.title ?? '' }
              })}
        </p>
      {:else}
        {#if data.plan.session?.topic}
          <p>
            <span class="font-semibold">{$_('page.trainingPlan.topic')}:</span>
            {data.plan.session.topic}
          </p>
        {/if}
        <p>
          <span class="font-semibold">{$_('page.trainingPlan.trainer')}:</span>
          {planTrainer
            ? `${planTrainer.firstname} ${planTrainer.lastname}`
            : $_('page.trainingPlan.trainerOpen')}
        </p>
      {/if}
      {#if data.plan.session?.notes}
        <p class="text-surface-600-400">{data.plan.session.notes}</p>
      {/if}
    </div>
    <Fa
      icon={faChevronRight}
      class="flex-none {planCancelled ? 'opacity-60' : 'text-surface-400-600'}"
    />
  </a>
{/if}

<!-- View toggle tabs -->
<div class="flex rounded-lg overflow-hidden border border-surface-300-700 mb-4">
  <button
    class="btn flex-1 rounded-none {!showLessonPlan
      ? 'preset-filled-primary-500'
      : 'preset-tonal-surface'}"
    onclick={() => (showLessonPlan = false)}
  >
    <Fa icon={faUsers} />
    <span>{$_('page.trainings.attendance')}</span>
  </button>
  <button
    class="btn flex-1 rounded-none {showLessonPlan
      ? 'preset-filled-primary-500'
      : 'preset-tonal-surface'}"
    onclick={() => (showLessonPlan = true)}
  >
    <Fa icon={faClipboardList} />
    <span>{$_('page.trainings.lessonPlan')}</span>
  </button>
</div>

{#if !showLessonPlan}
  <!-- Stats bar -->
  <div class="flex items-center gap-2 mb-3 flex-wrap">
    <span class="chip bg-surface-100-900 text-surface-900-50">
      <Fa icon={faUserCheck} size="sm" />
      <span>{presentParticipants.length} / {filteredData.length}</span>
    </span>
    {#if mainTrainers.length > 0}
      <span class="chip bg-surface-100-900 text-surface-900-50">
        <img class="inline-block w-3.5" src={trainerIcon} alt={$_('page.stats.mainTrainer')} />
        <span>{mainTrainers.length}</span>
      </span>
    {/if}
    {#if assistantTrainers.length > 0}
      <span class="chip bg-surface-100-900 text-surface-900-50">
        <Fa icon={faChalkboardTeacher} size="sm" />
        <span>{assistantTrainers.length}</span>
      </span>
    {/if}
    <!-- Daten-Assistent: a paper or Excel list, quiet beside the count. The
         negative margin keeps the 44px touch target from heightening the row. -->
    {#if data.canWrite && assistantTraining}
      <AssistantButton
        class="btn btn-sm -my-2.5 ml-auto text-surface-600-400 hover:bg-surface-200-800"
        label={$_('assistant.kinds.attendance.button')}
        onclick={() => (showAssistant = true)}
      />
    {/if}
  </div>

  <!-- Trainer warning -->
  {#if presentParticipants.length > 0 && !hasMainTrainer}
    <div class="flex items-center gap-4 p-4 rounded-lg preset-tonal-warning mb-3">
      <div><Fa icon={faExclamationTriangle} class="text-warning-600-400" /></div>
      <div class="flex-1">
        <p>
          <span class="font-bold">{$_('page.trainings.noMainTrainerWarning.title')}</span>
          {$_('page.trainings.noMainTrainerWarning.message')}
        </p>
      </div>
    </div>
  {/if}

  <!-- Search over the list, which also adds whoever is not on it -->
  <CheckinSearch
    bind:value={searchterm}
    listed={data.participants.map((p) => p.id)}
    canAdd={data.canWrite}
    oninput={filterData}
    onenter={toggleFirstMatch}
    onadd={addParticipant}
    onfocuschange={(focused) => (animateList = !focused)}
  >
    <!-- Participant list -->
    <ul class="flex flex-col gap-2">
      {#each filteredData as p (p.id)}
        <div
          class="item"
          animate:flip={{ delay: 0, duration: animateList ? 400 : 0, easing: quintInOut }}
        >
          <ParticipantCard
            member={p}
            badgeEmoji={data.badgeMap[p.id]}
            grade={data.gradeMap[p.id]?.find((g) => g.section === data.section)}
            medals={data.medalMap[p.id]}
            trialAttendedCount={data.trialCountMap[p.id]}
            trial={inTrial(p.id) ? data.trialMap[p.id] : undefined}
            date={data.date}
            onchange={changePresence}
            onremove={removeParticipant}
            readonly={!data.canWrite}
          />
        </div>
      {/each}
    </ul>
  </CheckinSearch>
{:else}
  {#await import('./LessonPlan.svelte') then { default: LessonPlan }}
    <LessonPlan
      trainingId={data.trainingId}
      date={data.date}
      readonly={!data.canWrite}
      autoOpen={lessonPlanAutoOpen}
      onautoopened={() => (lessonPlanAutoOpen = false)}
    />
  {/await}
{/if}

<BadgeCelebration badges={celebrationBadges} memberName={celebrationMemberName} />

{#if showAssistant && data.canWrite && assistantTraining}
  {@const training = assistantTraining}
  {#await Promise.all( [import('#lib/components/assistant/AssistantDialog.svelte'), import('#lib/components/assistant/AttendanceReview.svelte')] ) then [{ default: AssistantDialog }, { default: AttendanceReview }]}
    <AssistantDialog
      kind="attendance"
      context={{ trainingId: training.id, date: data.date }}
      onclose={closeAssistant}
    >
      {#snippet review(proposal, back)}
        <AttendanceReview
          {proposal}
          {training}
          date={data.date}
          roster={data.participants.map((p) => Number(p.id))}
          onback={back}
          onclose={closeAssistant}
          onapplied={assistantApplied}
          onpartial={() => (assistantSavedSome = true)}
        />
      {/snippet}
    </AssistantDialog>
  {/await}
{/if}
