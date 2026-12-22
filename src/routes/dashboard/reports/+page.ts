import { error, redirect } from '@sveltejs/kit';
import dayjs from 'dayjs';
import { supabaseClient } from '#lib/supabase.ts';
import { isAdmin } from '#lib/roles.ts';
import { buildActivityReport, reportPeriod } from '#lib/activityReport.ts';
import { loadActivityReportInputs } from '#lib/activityReportLoad.ts';
import type { PageLoad } from './$types';

// Einsätze (activity report): admins only
export const load: PageLoad = async ({ parent, url }) => {
  const { userProfile } = await parent();
  if (!isAdmin(userProfile)) redirect(303, '/dashboard');

  const today = dayjs().format('YYYY-MM-DD');
  const { from, to } = reportPeriod(url.searchParams, today);

  try {
    const inputs = await loadActivityReportInputs(supabaseClient, from, to);
    const planned = new Set(inputs.plannedIds);
    const report = buildActivityReport({
      from,
      to,
      today,
      members: inputs.members,
      trainings: inputs.trainings,
      trainerLogs: inputs.trainerLogs,
      held: inputs.held,
      events: inputs.events,
      eventLogs: inputs.eventLogs,
      plan: {
        trainings: inputs.trainings.filter((t) => planned.has(t.id)),
        sessions: inputs.sessions,
        breaks: inputs.breaks
      }
    });
    return { from, to, report };
  } catch (e) {
    console.error('Error loading the activity report:', e);
    error(500, (e as { message?: string }).message ?? 'Error loading the report');
  }
};
