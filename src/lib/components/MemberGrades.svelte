<script lang="ts">
  import { onMount } from 'svelte';
  import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
  import CreateButton from '#lib/components/assistant/CreateButton.svelte';
  import { takeAssistantRequest } from '#lib/assistant/autoOpen.ts';
  import { loadAssistantStatus } from '#lib/assistant/client.ts';
  import { modalDialog } from '#lib/modalDialog.ts';
  import type { GradeDefinition, MemberCurrentGrade, MemberGrade } from '#lib/models.ts';
  import { gradesBySection } from '#lib/gradeUtils.ts';
  import { supabaseClient } from '#lib/supabase.ts';
  import { invalidateQueryCache } from '#lib/queryCache.ts';
  import { toaster } from '#lib/toast.ts';
  import BeltStrip from './BeltStrip.svelte';
  import Fa from 'svelte-fa';
  import { faSpinner, faTrash } from '@fortawesome/free-solid-svg-icons';
  import dayjs from 'dayjs';
  import { _ } from 'svelte-i18n';

  let {
    memberId,
    current,
    history,
    definitions,
    onchanged,
    readonly = false,
    member
  }: {
    memberId: number;
    current: MemberCurrentGrade[];
    history: MemberGrade[];
    definitions: GradeDefinition[];
    onchanged?: () => void;
    /** Hide the add/remove controls (club area) */
    readonly?: boolean;
    /** Name and birthday, to check a Judo pass read by the assistant is this member's */
    member?: { firstname: string; lastname: string; birthday?: string | null };
  } = $props();

  let ladders = $derived(gradesBySection(definitions));
  let sections = $derived([...ladders.keys()]);
  let historySorted = $derived([...history].sort((a, b) => b.examDate.localeCompare(a.examDate)));

  let showAdd = $state(false);
  let showAssistant = $state(false);
  /** The gradings as the assistant reloaded them after a partial save, while it is open */
  let assistantHistory = $state<MemberGrade[] | null>(null);
  /** The assistant wrote (or tried to: a failed write may still commit): reload the member on close */
  let assistantSaved = false;
  let saving = $state(false);
  let confirmDeleteId: number | null = $state(null);
  let form = $state({ section: '', grade: '', examDate: '', note: '' });

  let gradeOptions = $derived(ladders.get(form.section) ?? []);

  function definitionOf(section: string, grade: string): GradeDefinition | undefined {
    return definitions.find((d) => d.section === section && d.grade === grade);
  }

  function formatDate(date: string): string {
    return dayjs(date).format('DD.MM.YYYY');
  }

  /** Suggest the next grade on the ladder for the section the member trains most recently. */
  function openAdd() {
    const section = current[0]?.section ?? sections[0] ?? '';
    const known = current.find((g) => g.section === section);
    form = {
      section,
      grade: known?.nextGrade ?? ladders.get(section)?.[0]?.grade ?? '',
      examDate: dayjs().format('YYYY-MM-DD'),
      note: ''
    };
    showAdd = true;
  }

  function onSectionChange() {
    const known = current.find((g) => g.section === form.section);
    form.grade = known?.nextGrade ?? ladders.get(form.section)?.[0]?.grade ?? '';
  }

  async function save() {
    if (!form.section || !form.grade || !form.examDate) return;
    saving = true;
    const { error } = await supabaseClient.from('member_grades').insert({
      memberId,
      section: form.section,
      grade: form.grade,
      examDate: form.examDate,
      note: form.note.trim() || null
    });
    saving = false;
    if (error) {
      console.error('Error saving grading:', error);
      toaster.error({ title: $_('grades.saveError') });
      return;
    }
    invalidateQueryCache('club:currentGrades');
    toaster.success({ title: $_('grades.saveSuccess') });
    showAdd = false;
    onchanged?.();
  }

  async function remove(id: number) {
    confirmDeleteId = null;
    const { error } = await supabaseClient.from('member_grades').delete().eq('id', id);
    if (error) {
      console.error('Error removing grading:', error);
      toaster.error({ title: $_('grades.deleteError') });
      return;
    }
    invalidateQueryCache('club:currentGrades');
    toaster.success({ title: $_('grades.deleteSuccess') });
    onchanged?.();
  }

  function closeAssistant() {
    showAssistant = false;
    assistantHistory = null;
    if (assistantSaved) {
      assistantSaved = false;
      invalidateQueryCache('club:currentGrades');
      onchanged?.();
    }
  }

  // Opened from the Daten-Assistent overview with ?assistant=grades
  // (the parameter is always removed, also when this viewer may not use it)
  onMount(() => {
    const requested = takeAssistantRequest('grades');
    if (!requested || readonly || !member || sections.length === 0) return;
    loadAssistantStatus().then((s) => (showAssistant = s.configured));
  });
</script>

<div class="flex justify-between items-center mb-3">
  <h3>{$_('grades.title')}</h3>
  {#if !readonly}
    <CreateButton
      class="btn preset-tonal-primary text-sm"
      label={$_('grades.addGrading')}
      onclick={openAdd}
      disabled={sections.length === 0}
      assistant={!!member && sections.length > 0}
      assistantLabel={$_('assistant.kinds.grades.title')}
      onassistant={() => (showAssistant = true)}
    />
  {/if}
</div>

{#if current.length === 0}
  <p class="text-surface-600-400">{$_('grades.noGrades')}</p>
{:else}
  <div class="divide-y divide-surface-200-800">
    {#each current as g (g.section)}
      <div class="flex items-center gap-3 py-2">
        <BeltStrip
          color={g.beltColor}
          color2={g.beltColor2}
          stripes={g.stripes}
          size="lg"
          title={g.grade}
        />
        <div class="flex-1 min-w-0">
          <p class="text-sm text-surface-600-400">{g.section}</p>
          <div class="font-semibold leading-tight">{g.grade}</div>
          <div class="text-xs text-surface-600-400">
            {$_('grades.examDate')}
            {formatDate(g.examDate)}
          </div>
        </div>
        {#if g.nextGrade}
          <div class="text-xs text-right font-semibold text-primary-500 flex-none leading-tight">
            {$_('grades.next')}<br />{g.nextGrade}
          </div>
        {/if}
      </div>
    {/each}
  </div>
{/if}

{#if historySorted.length > 0}
  <p class="text-sm font-medium text-surface-600-400 mt-4 mb-1.5">{$_('grades.history')}</p>
  <ul class="space-y-1.5 border-l-2 border-surface-300-700 pl-3">
    {#each historySorted as h (h.id)}
      {@const d = definitionOf(h.section, h.grade)}
      <li class="flex items-center gap-2 text-sm">
        <BeltStrip
          color={d?.beltColor ?? '#999'}
          color2={d?.beltColor2}
          stripes={d?.stripes}
          size="sm"
        />
        <span class="font-semibold">{h.grade}</span>
        <span class="text-surface-600-400 truncate">{h.section} · {formatDate(h.examDate)}</span>
        {#if h.note}
          <span class="text-surface-600-400 truncate hidden sm:inline">· {h.note}</span>
        {/if}
        {#if !readonly}
          <button
            class="btn-icon ml-auto text-surface-600-400 hover:text-error-600-400"
            title={$_('button.remove')}
            onclick={() => (confirmDeleteId = h.id)}
            aria-label={$_('button.remove')}
          >
            <Fa icon={faTrash} size="xs" />
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

{#if showAdd}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="modal-overlay"
    onclick={() => (showAdd = false)}
    onkeydown={(e) => {
      if (e.key === 'Escape') showAdd = false;
    }}
  >
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div use:modalDialog class="card modal-dialog" onclick={(e) => e.stopPropagation()}>
      <h3>{$_('grades.addGrading')}</h3>
      <form class="space-y-4" onsubmit={(e) => e.preventDefault()}>
        <label class="label">
          <span>{$_('grades.section')}</span>
          <select class="select" bind:value={form.section} onchange={onSectionChange}>
            {#each sections as s (s)}
              <option value={s}>{s}</option>
            {/each}
          </select>
        </label>
        <label class="label">
          <span>{$_('grades.grade')}</span>
          <select class="select" bind:value={form.grade}>
            {#each gradeOptions as g (g.grade)}
              <option value={g.grade}>{g.grade}</option>
            {/each}
          </select>
        </label>
        <label class="label">
          <span>{$_('grades.examDate')} *</span>
          <input class="input" type="date" bind:value={form.examDate} required />
        </label>
        <label class="label">
          <span>{$_('grades.note')}</span>
          <input class="input" type="text" bind:value={form.note} />
        </label>
      </form>
      <footer class="flex justify-end gap-2 mt-4">
        <button class="btn preset-tonal-surface" onclick={() => (showAdd = false)}>
          {$_('button.cancel')}
        </button>
        <button
          class="btn preset-filled-primary-500"
          disabled={saving || !form.section || !form.grade || !form.examDate}
          onclick={save}
        >
          {#if saving}
            <Fa icon={faSpinner} spin />
          {:else}
            {$_('button.save')}
          {/if}
        </button>
      </footer>
    </div>
  </div>
{/if}

{#if showAssistant && member && !readonly}
  {@const person = member}
  {#await Promise.all( [import('#lib/components/assistant/AssistantDialog.svelte'), import('#lib/components/assistant/GradesReview.svelte')] ) then [{ default: AssistantDialog }, { default: GradesReview }]}
    <AssistantDialog kind="grades" context={{ memberId }} onclose={closeAssistant}>
      {#snippet review(proposal, back)}
        <GradesReview
          {proposal}
          {memberId}
          member={person}
          {definitions}
          {current}
          history={assistantHistory ?? history}
          onback={back}
          oncancel={closeAssistant}
          onapplied={() => {
            assistantSaved = true;
            closeAssistant();
          }}
          onpartial={(reloaded) => {
            // The review stays open; a new reading compares against these
            assistantHistory = reloaded;
            assistantSaved = true;
          }}
        />
      {/snippet}
    </AssistantDialog>
  {/await}
{/if}

{#if confirmDeleteId !== null}
  {@const id = confirmDeleteId}
  <ConfirmDialog
    title={$_('dialog.confirm.title')}
    message={$_('grades.deleteConfirm')}
    confirmLabel={$_('button.delete')}
    oncancel={() => (confirmDeleteId = null)}
    onconfirm={() => remove(id)}
  />
{/if}
