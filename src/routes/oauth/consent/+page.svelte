<script lang="ts">
  import LogoImage from '../../LogoImage.svelte';
  import { _ } from 'svelte-i18n';
  import Fa from 'svelte-fa';
  import { faCircleInfo, faEye, faLock, faRobot } from '@fortawesome/free-solid-svg-icons';
  import { enhance } from '$app/forms';
  import { clubConfig } from '#lib/clubConfig.ts';
  import type { SubmitFunction } from '$app/forms';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  // The actions answer with a redirect to the assistant (another site):
  // followed here, since a form's redirect to another origin would need it
  // in the CSP's form-action once that is enforced (vite.config.js)
  let busy = $state(false);
  const followRedirect: SubmitFunction = () => {
    busy = true;
    return async ({ result, update }) => {
      if (result.type === 'redirect') {
        window.location.href = result.location;
        return;
      }
      busy = false;
      await update();
    };
  };
</script>

<svelte:head>
  <title>{$_('page.oauthConsent.title')} – Azumus</title>
</svelte:head>

<!-- Scrolls itself: the root layout clips its children under the DEV/DEMO banner. -->
<div class="h-full overflow-y-auto">
  <div class="mx-auto flex max-w-md flex-col items-center gap-6 px-4 pt-10 pb-10">
    <LogoImage />
    {#if data.state === 'expired'}
      <div class="card w-full space-y-3 border border-surface-200-800 bg-surface-50-950 p-5">
        <h1 class="h4">{$_('page.oauthConsent.expiredTitle')}</h1>
        <p>{$_('page.oauthConsent.expiredMessage')}</p>
      </div>
    {:else}
      <div class="card w-full space-y-4 border border-surface-200-800 bg-surface-50-950 p-5">
        <div class="flex items-center gap-3">
          <span
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full preset-tonal-primary"
            aria-hidden="true"
          >
            <Fa icon={faRobot} />
          </span>
          <h1 class="h4">
            {$_('page.oauthConsent.heading', { values: { client: data.client.name } })}
          </h1>
        </div>

        {#if data.state === 'notStaff'}
          <p>{$_('page.oauthConsent.notStaff')}</p>
        {:else}
          <p>
            {$_('page.oauthConsent.intro', {
              values: { client: data.client.name, club: clubConfig.name }
            })}
          </p>
          <ul class="space-y-2 text-sm">
            <li class="flex gap-2">
              <Fa icon={faEye} fw class="mt-1 shrink-0 text-primary-500" />
              <span>{$_('page.oauthConsent.reads')}</span>
            </li>
            <li class="flex gap-2">
              <Fa icon={faLock} fw class="mt-1 shrink-0 text-primary-500" />
              <span>{$_('page.oauthConsent.readOnly')}</span>
            </li>
            <li class="flex gap-2">
              <Fa icon={faCircleInfo} fw class="mt-1 shrink-0 text-primary-500" />
              <span>{$_('page.oauthConsent.personalData')}</span>
            </li>
          </ul>
        {/if}

        <dl class="space-y-1 rounded-container bg-surface-100-900 p-3 text-sm">
          <div class="flex flex-wrap justify-between gap-x-3">
            <dt class="text-surface-600-400">{$_('page.oauthConsent.signedInAs')}</dt>
            <dd class="break-all">{data.email}</dd>
          </div>
          <div class="flex flex-wrap justify-between gap-x-3">
            <dt class="text-surface-600-400">{$_('page.oauthConsent.returnsTo')}</dt>
            <dd class="font-mono break-all">{data.redirectHost}</dd>
          </div>
        </dl>

        {#if form?.failed}
          <p class="text-sm text-error-600-400" role="alert">{$_('page.oauthConsent.failed')}</p>
        {/if}

        <form method="POST" class="flex flex-wrap justify-end gap-2" use:enhance={followRedirect}>
          <input type="hidden" name="authorization_id" value={data.authorizationId} />
          <button
            type="submit"
            formaction="?/deny"
            class="btn preset-tonal-surface"
            disabled={busy}
          >
            {$_('page.oauthConsent.deny')}
          </button>
          {#if data.state === 'ask'}
            <button type="submit" formaction="?/approve" class="btn preset-filled-primary-500">
              {$_('page.oauthConsent.approve')}
            </button>
          {/if}
        </form>
      </div>
      {#if data.state === 'ask'}
        <p class="text-center text-xs text-surface-600-400">{$_('page.oauthConsent.revoke')}</p>
      {/if}
    {/if}
  </div>
</div>
