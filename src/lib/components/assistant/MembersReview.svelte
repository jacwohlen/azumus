<script lang="ts">
  import { untrack } from 'svelte';
  import { _ } from 'svelte-i18n';
  import Fa from 'svelte-fa';
  import {
    faCheck,
    faCircleExclamation,
    faClone,
    faRotateRight,
    faSpinner,
    faTriangleExclamation
  } from '@fortawesome/free-solid-svg-icons';
  import { supabaseClient } from '#lib/supabase.ts';
  import { toaster } from '#lib/toast.ts';
  import { fetchAllRows } from '#lib/assistant/attendance.ts';
  import {
    buildMemberInserts,
    groupLabels,
    initialInputs,
    insertMembers,
    markSaved,
    preselect,
    reviewMembers,
    summarizeMembers,
    type KnownMember,
    type MemberIssue,
    type MemberReviewRow,
    type MemberRowInput,
    type MemberRowStatus
  } from '#lib/assistant/members.ts';
  import { clubToday, MAX_LENGTH } from '#lib/assistant/proposals.ts';
  import { formatDay } from '#lib/assistant/events.ts';
  import type { MembersProposal } from '#lib/assistant/types.ts';

  /**
   * Review step of the Daten-Assistent for a member list: one editable row
   * per person, checked against all members already recorded (archived and
   * trial candidates too). Ticked rows become new members with the columns
   * of the "Mitglied erfassen" form; likely duplicates stay unticked and
   * existing members are never changed. Nothing is saved before the
   * members to compare with are loaded. When some inserts fail, the review
   * stays open: saved rows are marked and never written again.
   */
  let {
    proposal,
    onback,
    oncancel,
    onapplied,
    onpartial
  }: {
    proposal: MembersProposal;
    onback: () => void;
    oncancel: () => void;
    /** Everything was saved: close the dialog and reload the list */
    onapplied: () => void;
    /** Not everything was saved, the review stays open: the page reloads its list on close */
    onpartial: () => void;
  } = $props();

  const today = clubToday();

  let known = $state.raw<KnownMember[] | null>(null);
  let loading = $state(false);
  let loadFailed = $state(false);

  let inputs = $state<MemberRowInput[]>(untrack(() => initialInputs(proposal)));
  let preselected = false;
  let withGroups = $state(true);
  const hasGroups = untrack(() => proposal.members.some((m) => groupLabels(m.groups).length > 0));

  let rows = $derived(reviewMembers(proposal.members, inputs, { known: known ?? [], today }));
  let summary = $derived(summarizeMembers(rows));
  let count = $derived(summary.inserts);

  let progress = $state<{ done: number; total: number } | null>(null);
  let busy = $derived(progress !== null);
  let failures = $state<number[]>([]);
  let attempted = $state(false);
  let openFailures = $derived(failures.filter((i) => rows[i]?.selected && !rows[i].input.saved));
  let canApply = $derived(
    !busy && known !== null && !loading && !loadFailed && count > 0 && summary.blocking === 0
  );

  const STATUS_CLASS: Record<MemberRowStatus, string> = {
    new: 'preset-tonal-success',
    duplicate: 'preset-tonal-surface',
    invalid: 'preset-tonal-error',
    saved: 'preset-filled-success-500'
  };

  async function loadKnown(): Promise<KnownMember[] | null> {
    loading = true;
    loadFailed = false;
    try {
      const members = await fetchAllRows<KnownMember>((from, to) =>
        supabaseClient
          .from('members')
          .select('id, firstname, lastname, birthday, email, archivedAt')
          .order('id')
          .range(from, to)
      );
      known = members;
      if (!preselected) {
        inputs = preselect(inputs, reviewMembers(proposal.members, inputs, { known, today }));
        preselected = true;
      }
      return members;
    } catch (err) {
      console.error('Error loading the members to compare the assistant with:', err);
      loadFailed = true;
      return null;
    } finally {
      loading = false;
    }
  }
  loadKnown();

  function has(row: MemberReviewRow, ...codes: MemberIssue['code'][]): boolean {
    return row.errors.some((e) => codes.includes(e.code));
  }

  function statusLabel(status: MemberRowStatus): string {
    return status === 'saved'
      ? $_('assistant.members.saved')
      : $_(`assistant.review.status.${status}`);
  }

  function issueText(issue: MemberIssue): string {
    return $_(`assistant.members.issues.${issue.code}`);
  }

  function summaryLine(input: MemberRowInput): string {
    return [
      `${input.firstname} ${input.lastname}`.trim(),
      input.birthday ? formatDay(input.birthday) : '',
      input.email,
      input.mobile
    ]
      .filter(Boolean)
      .join(' · ');
  }

  async function apply() {
    if (!canApply) return;
    const writes = buildMemberInserts(rows, today, withGroups && hasGroups);
    if (writes.length === 0) return;
    failures = [];
    progress = { done: 0, total: writes.length };
    const outcome = await insertMembers(
      writes,
      (values) => supabaseClient.from('members').insert(values),
      (done) => {
        if (progress) progress.done = done;
      }
    );
    const saved = outcome.saved.length;
    const failed = outcome.failed.length;
    if (failed === 0) {
      progress = null;
      toaster.success({ title: $_('assistant.review.done', { values: { count: saved } }) });
      onapplied();
      return;
    }
    inputs = markSaved(
      inputs,
      outcome.saved.map((w) => w.row)
    );
    failures = outcome.failed.map((w) => w.row);
    attempted = true;
    onpartial();
    // An insert can commit and still report an error: a failed row that is
    // recorded now shows as a duplicate and is unticked
    const after = await loadKnown();
    if (after) {
      const recorded = reviewMembers(proposal.members, inputs, { known: after, today });
      inputs = inputs.map((input, i) =>
        failures.includes(i) && recorded[i].duplicate?.kind === 'existing'
          ? { ...input, include: false }
          : input
      );
    }
    progress = null;
    const names = outcome.failed
      .map((w) => `«${w.values.firstname} ${w.values.lastname}»`)
      .join(', ');
    const description = $_('assistant.members.failedNames', { values: { names } });
    if (saved > 0) {
      toaster.warning({
        title: $_('assistant.review.partial', { values: { saved, failed } }),
        description
      });
    } else {
      toaster.error({ title: $_('assistant.review.error'), description });
    }
  }
</script>

<div class="space-y-4">
  <p class="text-sm">{$_('assistant.members.intro', { values: { count: rows.length } })}</p>

  <div class="flex flex-wrap items-center gap-3">
    {#if hasGroups}
      <label class="flex items-center gap-2 text-sm">
        <input class="checkbox" type="checkbox" bind:checked={withGroups} disabled={busy} />
        <span>{$_('assistant.members.withGroups')}</span>
      </label>
    {/if}
    <div class="flex flex-wrap gap-1.5 text-xs">
      {#each Object.entries(summary.byStatus) as [status, n] (status)}
        {#if n > 0}
          <span class="badge {STATUS_CLASS[status as MemberRowStatus]}">
            {n} × {statusLabel(status as MemberRowStatus)}
          </span>
        {/if}
      {/each}
    </div>
  </div>

  {#if loadFailed}
    <div
      class="flex flex-wrap items-start gap-2 p-3 rounded-lg preset-tonal-error text-sm"
      role="alert"
    >
      <Fa icon={faCircleExclamation} class="mt-0.5 flex-none" />
      <span class="flex-1 min-w-48">{$_('assistant.members.compareFailed')}</span>
      <button
        type="button"
        class="btn btn-sm preset-tonal-surface"
        onclick={loadKnown}
        disabled={loading || busy}
      >
        <Fa icon={faRotateRight} />
        <span>{$_('assistant.events.compareRetry')}</span>
      </button>
    </div>
  {:else if loading || known === null}
    <p class="flex items-center gap-2 text-sm text-surface-600-400" aria-live="polite">
      <Fa icon={faSpinner} spin />
      <span>{$_('assistant.members.comparing')}</span>
    </p>
  {/if}

  {#if rows.length === 0}
    <p class="text-sm text-surface-600-400">{$_('assistant.members.empty')}</p>
  {:else}
    <ol class="space-y-2">
      {#each rows as row, i (i)}
        {@const input = row.input}
        {@const failed = openFailures.includes(i)}
        {@const labels = withGroups ? groupLabels(row.entry.groups) : []}
        <li
          class="card border p-3 space-y-2 {row.blocking || failed
            ? 'border-error-500'
            : 'border-surface-200-800'}"
          class:opacity-70={!row.selected}
        >
          <div class="flex flex-wrap items-center gap-2 text-sm">
            <span class="text-xs text-surface-600-400 tabular-nums">{i + 1}.</span>
            <span class="badge text-xs {STATUS_CLASS[row.status]}">
              {#if row.status === 'saved'}<Fa icon={faCheck} />{/if}
              <span>{statusLabel(row.status)}</span>
            </span>
            {#if row.entry.confidence === 'low'}
              <span class="badge text-xs preset-tonal-warning">
                {$_('assistant.review.uncertain')}
              </span>
            {/if}
            {#if !input.saved}
              <label class="ml-auto flex items-center gap-2">
                <input
                  class="checkbox"
                  type="checkbox"
                  checked={row.selected}
                  onchange={(e) => (inputs[i].include = e.currentTarget.checked)}
                  disabled={busy}
                />
                <span>
                  {row.status === 'duplicate'
                    ? $_('assistant.members.includeAnyway')
                    : $_('assistant.members.include')}
                </span>
              </label>
            {/if}
          </div>
          {#if row.entry.remark}
            <p class="text-xs italic text-surface-600-400 break-words">{row.entry.remark}</p>
          {/if}

          {#if row.duplicate?.kind === 'existing'}
            {@const m = row.duplicate.member}
            <div class="flex items-start gap-2 p-2 rounded-lg preset-tonal-surface text-xs">
              <Fa icon={faClone} class="mt-0.5 flex-none" />
              <p class="min-w-0 break-words">
                {$_(`assistant.members.duplicateOf.${row.duplicate.reason}`, {
                  values: { name: `${m.firstname} ${m.lastname}` }
                })}
                {#if m.birthday}· {formatDay(m.birthday)}{/if}
                {#if m.archivedAt}· {$_('assistant.members.archived')}{/if}
              </p>
            </div>
          {:else if row.duplicate?.kind === 'row'}
            <p class="flex items-start gap-2 text-xs text-surface-600-400">
              <Fa icon={faClone} class="mt-0.5 flex-none" />
              <span>
                {$_('assistant.members.duplicateOfRow', {
                  values: { row: row.duplicate.index + 1 }
                })}
              </span>
            </p>
          {/if}

          {#if row.selected}
            <div class="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
              <label class="label">
                <span class="text-xs">{$_('page.members.firstName')} *</span>
                <input
                  class="input text-sm"
                  class:border-error-500={has(row, 'noFirstname')}
                  aria-invalid={has(row, 'noFirstname')}
                  type="text"
                  maxlength={MAX_LENGTH.name}
                  bind:value={inputs[i].firstname}
                  disabled={busy}
                />
              </label>
              <label class="label">
                <span class="text-xs">{$_('page.members.lastName')} *</span>
                <input
                  class="input text-sm"
                  class:border-error-500={has(row, 'noLastname')}
                  aria-invalid={has(row, 'noLastname')}
                  type="text"
                  maxlength={MAX_LENGTH.name}
                  bind:value={inputs[i].lastname}
                  disabled={busy}
                />
              </label>
              <label class="label">
                <span class="text-xs">{$_('page.members.birthday')}</span>
                <input
                  class="input text-sm"
                  class:border-error-500={has(row, 'badBirthday', 'futureBirthday')}
                  aria-invalid={has(row, 'badBirthday', 'futureBirthday')}
                  type="date"
                  max={today}
                  bind:value={inputs[i].birthday}
                  disabled={busy}
                />
              </label>
              <label class="label">
                <span class="text-xs">{$_('page.members.email')}</span>
                <input
                  class="input text-sm"
                  class:border-error-500={has(row, 'badEmail')}
                  aria-invalid={has(row, 'badEmail')}
                  type="email"
                  maxlength={MAX_LENGTH.email}
                  bind:value={inputs[i].email}
                  disabled={busy}
                />
              </label>
              <label class="label">
                <span class="text-xs">{$_('page.members.mobile')}</span>
                <input
                  class="input text-sm"
                  type="tel"
                  maxlength={MAX_LENGTH.phone}
                  bind:value={inputs[i].mobile}
                  disabled={busy}
                />
              </label>
              <label class="label">
                <span class="text-xs">{$_('page.members.licenseNumber')}</span>
                <input
                  class="input text-sm"
                  type="text"
                  maxlength={MAX_LENGTH.short}
                  bind:value={inputs[i].licenseNumber}
                  disabled={busy}
                />
              </label>
            </div>
            {#if labels.length > 0}
              <div class="flex flex-wrap gap-1">
                {#each labels as label (label)}
                  <span class="chip preset-tonal-secondary text-xs">{label}</span>
                {/each}
              </div>
            {/if}
          {:else}
            <p class="text-sm break-words">{summaryLine(input)}</p>
          {/if}

          {#if row.selected && (row.errors.length > 0 || row.warnings.length > 0)}
            <ul class="space-y-0.5 text-xs">
              {#each row.errors as issue (issue.code)}
                <li class="flex items-start gap-1.5 text-error-600-400">
                  <Fa icon={faCircleExclamation} class="mt-0.5 flex-none" />
                  <span>{issueText(issue)}</span>
                </li>
              {/each}
              {#each row.warnings as issue (issue.code)}
                <li class="flex items-start gap-1.5 text-warning-800-200">
                  <Fa icon={faTriangleExclamation} class="mt-0.5 flex-none" />
                  <span>{issueText(issue)}</span>
                </li>
              {/each}
            </ul>
          {/if}
          {#if failed}
            <p class="flex items-start gap-1.5 text-xs text-error-600-400">
              <Fa icon={faCircleExclamation} class="mt-0.5 flex-none" />
              <span>{$_('assistant.members.saveFailed')}</span>
            </p>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}

  <footer class="flex flex-wrap items-center justify-end gap-2 pt-2">
    <p class="mr-auto text-xs text-surface-600-400" aria-live="polite">
      {#if progress}
        {$_('assistant.events.progress', { values: progress })}
      {:else if summary.blocking > 0}
        {$_('assistant.members.blocked', { values: { count: summary.blocking } })}
      {:else if openFailures.length > 0}
        {$_('assistant.members.retry', { values: { count: openFailures.length } })}
      {:else if count === 0}
        {$_('assistant.review.nothing')}
      {/if}
    </p>
    <button type="button" class="btn preset-tonal-surface" onclick={onback} disabled={busy}>
      {$_('assistant.review.back')}
    </button>
    <button type="button" class="btn preset-tonal-surface" onclick={oncancel} disabled={busy}>
      {attempted ? $_('button.close') : $_('button.cancel')}
    </button>
    <button
      type="button"
      class="btn preset-filled-primary-500"
      disabled={!canApply}
      onclick={apply}
    >
      {#if progress}
        <Fa icon={faSpinner} spin />
        <span>{$_('assistant.review.applying')}</span>
      {:else}
        <Fa icon={faCheck} />
        <span>{$_('assistant.review.apply', { values: { count } })}</span>
      {/if}
    </button>
  </footer>
</div>
