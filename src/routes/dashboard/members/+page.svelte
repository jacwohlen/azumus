<script lang="ts">
  import { onMount } from 'svelte';
  import CreateButton from '#lib/components/assistant/CreateButton.svelte';
  import { takeAssistantRequest } from '#lib/assistant/autoOpen.ts';
  import { loadAssistantStatus } from '#lib/assistant/client.ts';
  import { modalDialog } from '#lib/modalDialog.ts';
  import type { PageData } from './$types';
  import Fa from 'svelte-fa';
  import { faChevronRight, faCodeMerge, faPlus } from '@fortawesome/free-solid-svg-icons';
  import { _ } from 'svelte-i18n';
  import { supabaseClient } from '#lib/supabase.ts';
  import { invalidateQueryCache } from '#lib/queryCache.ts';
  import { toaster } from '#lib/toast.ts';
  import { invalidate } from '$app/navigation';
  import { isCurrentMember, statusChip, visibleLabels } from '#lib/memberStatus.ts';

  let { data }: { data: PageData } = $props();
  let searchTerm = $state('');
  // Non-members and people who left only on request
  let showAll = $state(false);
  let isSubmitting = $state(false);
  let showMemberFormDialog = $state(false);
  let showAssistant = $state(false);

  // Opened from the Daten-Assistent overview or the setup guide with ?assistant=members
  onMount(() => {
    if (!takeAssistantRequest('members') || !data.canWrite) return;
    loadAssistantStatus().then((s) => (showAssistant = s.configured));
  });

  /** The review saved part of the list and stays open: reload the list once it closes */
  let assistantSavedSome = false;

  function reloadMembers() {
    invalidateQueryCache('members:');
    invalidate('members:list');
  }

  function assistantApplied() {
    assistantSavedSome = false;
    showAssistant = false;
    reloadMembers();
  }

  function closeAssistant() {
    showAssistant = false;
    if (!assistantSavedSome) return;
    assistantSavedSome = false;
    reloadMembers();
  }

  // Precompute lowercased search keys once per list load so typing stays 60fps
  // even with hundreds of members on budget phones.
  let indexedMembers = $derived(
    data.members.map((m) => ({
      member: m,
      current: isCurrentMember(m.membership_status),
      firstlast: `${m.firstname} ${m.lastname}`.toLowerCase(),
      lastfirst: `${m.lastname} ${m.firstname}`.toLowerCase()
    }))
  );

  let filtered = $derived.by(() => {
    const q = searchTerm.toLowerCase().trim();
    const visible: typeof data.members = [];
    let hidden = 0;
    for (const item of indexedMembers) {
      if (q && !item.firstlast.includes(q) && !item.lastfirst.includes(q)) continue;
      if (showAll || item.current) {
        visible.push(item.member);
      } else {
        hidden++;
      }
    }
    return { shown: visible, hiddenMatches: hidden };
  });

  let shown = $derived(filtered.shown);
  // Matches among the hidden non-members, so nobody creates a duplicate by mistake
  let hiddenMatches = $derived(filtered.hiddenMatches);

  function showMemberForm() {
    showMemberFormDialog = true;
  }

  async function addMember(
    result:
      | {
          id?: string;
          firstname: string;
          lastname: string;
          birthday?: string;
          mobile?: string;
          email?: string;
          license_number?: string;
          notes?: string;
          labels: string[];
        }
      | undefined
  ) {
    if (!result) return;

    isSubmitting = true;

    try {
      // Filter out empty id field for new members
      const { id, ...memberData } = result;
      const dataToInsert = {
        ...memberData,
        email: memberData.email || null,
        license_number: memberData.license_number?.trim() || null,
        notes: memberData.notes || null,
        labels: result.labels || ['new'],
        // Only include id if it's not empty (for editing existing members)
        ...(id && id.trim() !== '' && { id: parseInt(id) })
      };

      const { error } = await supabaseClient.from('members').insert(dataToInsert).select().single();

      if (error) {
        throw error;
      }

      // Close modal and refresh only after the insert succeeds
      showMemberFormDialog = false;
      invalidateQueryCache('members:');
      invalidate('members:list');

      // Show success toast
      toaster.success({ title: $_('page.members.createdSuccess') });
    } catch (error) {
      console.error('Error creating member:', error);
      toaster.error({ title: $_('page.members.createError') });
    } finally {
      isSubmitting = false;
    }
  }
</script>

<div class="page-header">
  <h1>{$_('page.members.title')}</h1>
  <div class="flex gap-2">
    {#if data.isAdmin}
      <a href="/dashboard/members/duplicates" class="btn preset-tonal-surface">
        <Fa icon={faCodeMerge} />
        <span>{$_('page.members.duplicates.link')}</span>
      </a>
    {/if}
    {#if data.canWrite}
      <CreateButton
        label={$_('page.members.addMember')}
        icon={faPlus}
        onclick={showMemberForm}
        assistantLabel={$_('assistant.kinds.members.title')}
        onassistant={() => (showAssistant = true)}
      />
    {/if}
  </div>
</div>

{#if showAssistant && data.canWrite}
  {#await Promise.all( [import('#lib/components/assistant/AssistantDialog.svelte'), import('#lib/components/assistant/MembersReview.svelte')] ) then [{ default: AssistantDialog }, { default: MembersReview }]}
    <AssistantDialog kind="members" onclose={closeAssistant}>
      {#snippet review(proposal, back)}
        <MembersReview
          {proposal}
          onback={back}
          oncancel={closeAssistant}
          onapplied={assistantApplied}
          onpartial={() => (assistantSavedSome = true)}
        />
      {/snippet}
    </AssistantDialog>
  {/await}
{/if}

{#if showMemberFormDialog}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="modal-overlay"
    onclick={() => (showMemberFormDialog = false)}
    onkeydown={(e) => {
      if (e.key === 'Escape') showMemberFormDialog = false;
    }}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      use:modalDialog
      class="card modal-dialog modal-dialog-lg"
      onclick={(e) => e.stopPropagation()}
    >
      <h3>{$_('page.members.addMember')}</h3>
      {#await import('./MemberForm.svelte') then { default: MemberForm }}
        <MemberForm
          {isSubmitting}
          onclose={() => (showMemberFormDialog = false)}
          onsubmit={addMember}
        />
      {/await}
    </div>
  </div>
{/if}

<div class="mb-4 space-y-2">
  <input
    class="input"
    bind:value={searchTerm}
    type="text"
    placeholder={$_('page.trainings.searchMembersPlaceholder')}
  />
  <label class="flex items-center gap-2 text-sm">
    <input class="checkbox" type="checkbox" bind:checked={showAll} />
    <span>{$_('page.members.showAll')}</span>
  </label>
</div>

<ul class="flex flex-col gap-2 list-virtualized">
  {#each shown as m (m.id)}
    {@const status = statusChip(m.membership_status)}
    <li>
      <a href={'/dashboard/members/' + m.id} class="list-item list-item-link">
        <div class="relative inline-block flex-shrink-0">
          <div class="avatar-initials">
            {m.lastname.charAt(0)}{m.firstname.charAt(0)}
          </div>
        </div>
        <span class="list-item-content">
          <dt class="font-bold truncate">
            {m.lastname}
            {m.firstname}{#if data.badgeMap[m.id]}<span
                class="ml-1 inline-block text-base leading-none align-middle"
                >{data.badgeMap[m.id]}</span
              >{/if}
          </dt>
          <dd class="flex flex-wrap gap-1">
            {#if status}
              <span class="chip preset-tonal-surface text-xs"
                >{$_(`page.members.status.${status}`)}</span
              >
            {/if}
            {#each visibleLabels(m.labels) as l (l)}
              <span class="chip preset-tonal-secondary text-xs">{l}</span>
            {/each}
          </dd>
        </span>
        <Fa icon={faChevronRight} class="text-surface-400-600 flex-none" />
      </a>
    </li>
  {/each}
</ul>
{#if shown.length === 0}
  <p class="empty-state">
    {searchTerm.trim() ? $_('page.members.noResults') : $_('page.members.empty')}
  </p>
{/if}
{#if searchTerm.trim() && hiddenMatches > 0}
  <p class="text-sm text-surface-600-400 mt-3">
    {$_('page.members.hiddenMatches', { values: { count: hiddenMatches } })}
    <button class="anchor" onclick={() => (showAll = true)}>{$_('page.members.showAll')}</button>
  </p>
{/if}
