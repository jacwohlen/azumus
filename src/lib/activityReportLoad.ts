import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from './assistant/attendance.ts';
import { endsOnOrAfter } from './eventUtils.ts';
import type { TrainingPlanBreak, TrainingPlanSession } from './models.ts';
import type { PlanTraining } from './trainingPlanUtils.ts';
import type {
  ReportEvent,
  ReportEventLog,
  ReportHeldSession,
  ReportPerson,
  ReportTrainerLog,
  ReportTraining
} from './activityReport.ts';

/**
 * What the Einsätze report of a period is computed from
 * (buildActivityReport()), read under the caller's RLS: by the admin page
 * (/dashboard/reports, the browser's client) and by the MCP server's
 * report tool (an AI assistant's token, docs/MCP.md). The API's report
 * (/api/v1/reports/activity) reads the same through api_activity_report().
 */
export interface ActivityReportInputs {
  /** The members named in the report: trainers, coaches, planned trainers */
  members: ReportPerson[];
  trainings: (ReportTraining & PlanTraining)[];
  /** The trainings in the training plan */
  plannedIds: number[];
  trainerLogs: ReportTrainerLog[];
  held: ReportHeldSession[];
  events: ReportEvent[];
  eventLogs: ReportEventLog[];
  sessions: TrainingPlanSession[];
  breaks: TrainingPlanBreak[];
}

/** Ids per .in() filter, so the request URL stays short */
const ID_CHUNK = 200;

function chunks(ids: number[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) out.push(ids.slice(i, i + ID_CHUNK));
  return out;
}

async function byIds<T>(
  ids: number[],
  query: (chunk: number[]) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  if (ids.length === 0) return [];
  const results = await Promise.all(chunks(ids).map((chunk) => query(chunk)));
  const rows: T[] = [];
  for (const { data, error } of results) {
    if (error) throw error;
    rows.push(...(data ?? []));
  }
  return rows;
}

/** Everything the report of from … to (YYYY-MM-DD, inclusive) needs; throws on an error */
export async function loadActivityReportInputs(
  client: SupabaseClient,
  from: string,
  to: string
): Promise<ActivityReportInputs> {
  const [trainerLogs, held, events, trainings, planned, sessions, breaks] = await Promise.all([
    fetchAllRows<ReportTrainerLog>((a, b) =>
      client
        .from('logs')
        .select('date, trainingId, memberId, trainerRole')
        .in('trainerRole', ['main_trainer', 'assistant'])
        .gte('date', from)
        .lte('date', to)
        .not('memberId', 'is', null)
        .order('date')
        .order('trainingId')
        .order('memberId')
        .range(a, b)
        .returns<ReportTrainerLog[]>()
    ),
    fetchAllRows<ReportHeldSession>((a, b) =>
      client
        .from('view_logs_summary')
        .select('date, trainingId, count, mainTrainerCount, totalTrainerCount, hasLessonPlan')
        .gte('date', from)
        .lte('date', to)
        .order('date')
        .order('trainingId')
        .range(a, b)
        .returns<ReportHeldSession[]>()
    ),
    fetchAllRows<ReportEvent>((a, b) =>
      client
        .from('events')
        .select('id, title, date, date_to, section')
        .lte('date', to)
        .or(endsOnOrAfter(from))
        .order('date')
        .order('id')
        .range(a, b)
        .returns<ReportEvent[]>()
    ),
    fetchAllRows<ReportTraining & PlanTraining>((a, b) =>
      client
        .from('trainings')
        .select('id, title, section, weekday, dateFrom, mainTrainerId')
        .order('id')
        .range(a, b)
        .returns<(ReportTraining & PlanTraining)[]>()
    ),
    client
      .from('training_plan_trainings')
      .select('training_id')
      .returns<{ training_id: number }[]>(),
    fetchAllRows<TrainingPlanSession>((a, b) =>
      client
        .from('training_plan_sessions')
        .select('*')
        .gte('date', from)
        .lte('date', to)
        .order('id')
        .range(a, b)
        .returns<TrainingPlanSession[]>()
    ),
    client
      .from('training_plan_breaks')
      .select('id, title, date_from, date_to, cancels_training')
      .lte('date_from', to)
      .gte('date_to', from)
      .order('date_from')
      .returns<TrainingPlanBreak[]>()
  ]);
  if (planned.error) throw planned.error;
  if (breaks.error) throw breaks.error;

  // Check-ins at the events (participants and coaches): '*' so the
  // half-day column ("coachDay") comes along where the database has it,
  // and nothing breaks where it does not yet
  const eventLogs = (
    await Promise.all(
      chunks(events.map((e) => e.id)).map((chunk) =>
        fetchAllRows<ReportEventLog>((a, b) =>
          client
            .from('event_logs')
            .select('*')
            .in('eventId', chunk)
            .order('id')
            .range(a, b)
            .returns<ReportEventLog[]>()
        )
      )
    )
  ).flat();
  const coachLogs = eventLogs.filter((l) => l.isCoach);

  const plannedIds = (planned.data ?? []).map((p) => p.training_id);
  const plannedSet = new Set(plannedIds);
  const memberIds = [
    ...new Set([
      ...trainerLogs.map((l) => l.memberId),
      ...coachLogs.map((c) => c.memberId),
      ...sessions.flatMap((s) => (s.trainer_id != null ? [s.trainer_id] : [])),
      ...trainings
        .filter((t) => plannedSet.has(t.id))
        .flatMap((t) => (t.mainTrainerId != null ? [t.mainTrainerId] : []))
    ])
  ];
  const members = await byIds<ReportPerson>(memberIds, (chunk) =>
    client
      .from('members')
      .select('id, firstname, lastname')
      .in('id', chunk)
      .returns<ReportPerson[]>()
  );

  return {
    members,
    trainings,
    plannedIds,
    trainerLogs,
    held,
    events,
    eventLogs,
    sessions,
    breaks: breaks.data ?? []
  };
}
