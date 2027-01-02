import type { PageLoad } from './$types';
import { supabaseClient } from '#lib/supabase.ts';
import dayjs from 'dayjs';

export const load: PageLoad = async ({ params }) => {
  const today = dayjs().format('YYYY-MM-DD');
  const [logs, sessions, breaks, people] = await Promise.all([
    supabaseClient
      .from('view_logs_summary')
      .select('date, count, totalTrainerCount, hasLessonPlan')
      .eq('trainingId', params.trainingId)
      .order('date', { ascending: false }),
    supabaseClient
      .from('training_plan_sessions')
      .select('*, trainer:members!training_plan_sessions_trainer_id_fkey (firstname, lastname)')
      .eq('training_id', params.trainingId),
    supabaseClient
      .from('training_plan_breaks')
      .select('*')
      .gte('date_to', dayjs().subtract(1, 'year').format('YYYY-MM-DD')),
    supabaseClient
      .from('participants')
      .select('memberId, trialStartDate, members:memberId (id, firstname, lastname, labels)')
      .eq('trainingId', params.trainingId)
  ]);
  return {
    today,
    logs: logs.data ?? [],
    sessions: sessions.data ?? [],
    breaks: breaks.data ?? [],
    people: people.data ?? []
  };
};
