import type { PageLoad } from './$types';
import type { ChecklistTrial, MMember } from './types';
import type {
  MedalCounts,
  MemberSectionGrade,
  TrainingPlanBreak,
  TrainingPlanSession,
  TrialStatus
} from '#lib/models.ts';
import {
  getMembersCurrentGrades,
  getMembersMedalCounts,
  getMembersTopBadges
} from '#lib/sharedLookups.ts';
import { supabaseClient } from '#lib/supabase.ts';
import { error as err } from '@sveltejs/kit';
import { buildMembersWithStreaks } from '#lib/trainingUtils.ts';
import { breakOn } from '#lib/trainingPlanUtils.ts';
import { displayConfig, loadAppSettings } from '#lib/appSettings.ts';
import { moduleOn } from '#lib/modules.ts';

export const load = (async ({ params, parent }) => {
  // Page loads run concurrently with the root layout load, so the streak
  // waits for any admin-configured streak length (already hydrated on cold
  // loads); club-wide lookups (`topBadges`, `grades`, `medalCounts`) share a
  // 60s browser cache so switching weeks drops from 9 queries to 4.
  const settings = loadAppSettings();
  const [
    parentData,
    checklistResult,
    streakResult,
    topBadges,
    grades,
    medalCounts,
    { data: trialMembers },
    { data: planSession },
    { data: planBreaks }
  ] = await Promise.all([
    parent(),
    supabaseClient
      .rpc('get_checklist_members', {
        d: params.date,
        tid: params.trainingId
      })
      .order('lastname', { ascending: true })
      .order('firstname', { ascending: true }),
    settings.then(() =>
      supabaseClient.rpc('get_checklist_member_streak', {
        tid: params.trainingId,
        before_date: params.date,
        n: displayConfig.checklistStreakLength
      })
    ),
    getMembersTopBadges(),
    getMembersCurrentGrades(),
    getMembersMedalCounts(),
    supabaseClient
      .from('view_trial_members')
      .select('id, attendedCount, trialStatus, trialConfirmedAt'),
    // Trainingsplanung: what the TK planned for this date
    supabaseClient
      .from('training_plan_sessions')
      .select('*, trainer:members!training_plan_sessions_trainer_id_fkey (firstname, lastname)')
      .eq('training_id', params.trainingId)
      .eq('date', params.date)
      .maybeSingle<
        TrainingPlanSession & { trainer: { firstname: string; lastname: string } | null }
      >(),
    supabaseClient
      .from('training_plan_breaks')
      .select('id, title, date_from, date_to, cancels_training')
      .lte('date_from', params.date)
      .gte('date_to', params.date)
      .returns<TrainingPlanBreak[]>()
  ]);

  if (checklistResult.error) {
    throw err(404, checklistResult.error);
  }

  const badgeMap: Record<string, string> = {};
  for (const tb of topBadges) {
    badgeMap[tb.memberId] = tb.emoji;
  }

  // Current grade per member in every section; the page picks the training's section
  const gradeMap: Record<string, MemberSectionGrade[]> = {};
  // Switched-off modules show nothing here (the settings are loaded by now)
  for (const g of moduleOn('grades') ? grades : []) {
    (gradeMap[g.memberId] ??= []).push(g);
  }

  const medalMap: Record<string, MedalCounts> = {};
  for (const m of moduleOn('medals') ? medalCounts : []) {
    medalMap[m.memberId] = m;
  }

  // Attended-session count per trial member ("probetraining" label), so the
  // checklist can flag candidates who have reached the membership threshold.
  // Their status tells the checklist who is still in the trial: removing one
  // of them reports a no-show (remove_trial_participant()).
  const trialCountMap: Record<string, number> = {};
  const trialMap: Record<string, ChecklistTrial> = {};
  const startDates = new Map<number, string>();
  const layoutData = parentData as unknown as {
    participants?: { memberId: number; trialStartDate?: string | null }[];
    isPlannedTraining?: boolean;
  };
  const layoutParticipants = layoutData.participants ?? [];
  for (const s of layoutParticipants) {
    if (s.trialStartDate) startDates.set(s.memberId, s.trialStartDate);
  }
  if (Array.isArray(trialMembers)) {
    for (const t of trialMembers as {
      id: number;
      attendedCount: number;
      trialStatus: TrialStatus | null;
      trialConfirmedAt: string | null;
    }[]) {
      trialCountMap[t.id] = t.attendedCount;
      trialMap[t.id] = {
        status: t.trialStatus,
        confirmedAt: t.trialConfirmedAt,
        startDate: startDates.get(t.id) ?? null
      };
    }
  }

  return {
    trainingId: params.trainingId,
    date: params.date,
    participants: buildMembersWithStreaks(
      checklistResult.data,
      streakResult.data || []
    ) as MMember[],
    badgeMap,
    gradeMap,
    medalMap,
    trialCountMap,
    trialMap,
    plan: !moduleOn('trainingPlan')
      ? null
      : layoutData.isPlannedTraining
        ? { session: planSession ?? null, break: breakOn(params.date, planBreaks ?? []) }
        : planSession
          ? { session: planSession, break: null }
          : null
  };
}) satisfies PageLoad;
