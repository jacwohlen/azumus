/**
 * The tools of the MCP server (docs/MCP.md): read-only views of the club's
 * data for an AI assistant, queried with the signed-in person's token, so
 * RLS decides what they see exactly as in the app (and the database
 * refuses every write for such a token, 20261222120000_mcp_read_only.sql).
 * Where the API for other systems has the same view (training plan,
 * events, Einsätze), the answer is built by the same code
 * (src/lib/publicApi.ts), from what the person may read.
 *
 * Never in an answer: e-mail, phone, address, notes, photos, the full
 * birthday (only the year), license numbers, anything of the trial
 * process. The answers are compact JSON, the model reads them.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '#lib/assistant/attendance.ts';
import { loadActivityReportInputs } from '#lib/activityReportLoad.ts';
import { addDays, zurichToday } from '#lib/calendarFeed.ts';
import { endsOnOrAfter } from '#lib/eventUtils.ts';
import type {
  MembershipStatus,
  TrainingPlanBreak,
  TrainingPlanSession,
  UserRole
} from '#lib/models.ts';
import {
  buildApiActivityReport,
  buildApiEventParticipants,
  buildApiEvents,
  buildApiTrainingPlan,
  parseActivityReportQuery,
  parseEventsQuery,
  parseRange,
  parseTrainingPlanQuery,
  time,
  type ApiEventData,
  type ApiParticipantData,
  type ApiPlanTraining
} from '#lib/publicApi.ts';
import type { ToolDefinition, ToolHost, ToolResult } from './protocol.ts';
import type { ModuleConfig, ModuleId } from '#lib/modules.ts';

export interface ToolContext {
  /** A Supabase client sending the person's token */
  client: SupabaseClient;
  /** The person's role (staff only reach the tools) */
  role: UserRole;
  now: Date;
  /** The club's modules (src/lib/modules.ts); a tool of a module that is off is not offered */
  modules?: ModuleConfig;
}

/** A mistake in the arguments: told to the model, which can correct it */
export class ToolInputError extends Error {}

const MEMBERSHIP_STATUSES: readonly MembershipStatus[] = [
  'active',
  'passive',
  'trial',
  'non_member',
  'left'
];

/** Attendance rows per answer; a longer period must be narrowed */
export const MAX_ATTENDANCE_ROWS = 5000;
const ID_CHUNK = 200;

// ----- Arguments -----

type Args = Record<string, unknown>;

function optionalString(args: Args, key: string): string | undefined {
  const v = args[key];
  if (v == null || v === '') return undefined;
  if (typeof v !== 'string') throw new ToolInputError(`${key} must be a string`);
  return v.trim();
}

function optionalId(args: Args, key: string): number | undefined {
  const v = args[key];
  if (v == null || v === '') return undefined;
  const n = typeof v === 'string' && /^\d{1,10}$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || n > 2147483647) {
    throw new ToolInputError(`${key} must be an id (a positive whole number)`);
  }
  return n;
}

function requiredId(args: Args, key: string): number {
  const id = optionalId(args, key);
  if (id == null) throw new ToolInputError(`${key} is required`);
  return id;
}

function optionalIds(args: Args, key: string): number[] | undefined {
  const v = args[key];
  if (v == null) return undefined;
  if (!Array.isArray(v)) throw new ToolInputError(`${key} must be a list of ids`);
  return v.map((_, i) => requiredId(v as unknown as Args, String(i)));
}

function optionalBoolean(args: Args, key: string): boolean | undefined {
  const v = args[key];
  if (v == null) return undefined;
  if (typeof v !== 'boolean') throw new ToolInputError(`${key} must be true or false`);
  return v;
}

/** from / to as URL parameters, so the API's parsers check them the same way */
function rangeParams(args: Args, extra: Record<string, string | undefined> = {}): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({
    from: optionalString(args, 'from'),
    to: optionalString(args, 'to'),
    ...extra
  })) {
    if (value != null) params.set(key, value);
  }
  return params;
}

/** from / to with defaults: defaultFrom, and `days` days from from */
function dateRange(args: Args, defaultFrom: string, days: number) {
  const r = parseRange(rangeParams(args), defaultFrom, days);
  if (!r.ok) throw new ToolInputError(r.message);
  return r.range;
}

function parsed<T>(result: { ok: true; query: T } | { ok: false; message: string }): T {
  if (!result.ok) throw new ToolInputError(result.message);
  return result.query;
}

const dateProperty = (description: string) => ({
  type: 'string',
  format: 'date',
  description
});

// ----- Reading -----

async function byIds<T>(
  ids: number[],
  query: (chunk: number[]) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await query(ids.slice(i, i + ID_CHUNK));
    if (error) throw error;
    rows.push(...(data ?? []));
  }
  return rows;
}

interface NameRow {
  id: number;
  firstname: string | null;
  lastname: string | null;
}

function fullName(m: NameRow | undefined): string {
  return [m?.firstname?.trim(), m?.lastname?.trim()].filter(Boolean).join(' ');
}

async function memberNames(client: SupabaseClient, ids: number[]): Promise<Map<number, string>> {
  const rows = await byIds<NameRow>([...new Set(ids)], (chunk) =>
    client.from('members').select('id, firstname, lastname').in('id', chunk).returns<NameRow[]>()
  );
  return new Map(rows.map((m) => [m.id, fullName(m)]));
}

interface TrainingRow {
  id: number;
  title: string;
  section: string | null;
  weekday: string;
  dateFrom: string | null;
  dateTo: string | null;
  ageFrom: number | null;
  ageTo: number | null;
  mainTrainerId: number | null;
}

async function loadTrainings(client: SupabaseClient): Promise<TrainingRow[]> {
  const { data, error } = await client
    .from('trainings')
    .select('id, title, section, weekday, dateFrom, dateTo, ageFrom, ageTo, mainTrainerId')
    .order('id')
    .returns<TrainingRow[]>();
  if (error) throw error;
  return data ?? [];
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

async function listTrainings({ client }: ToolContext) {
  const [trainings, planned] = await Promise.all([
    loadTrainings(client),
    client
      .from('training_plan_trainings')
      .select('training_id')
      .returns<{ training_id: number }[]>()
  ]);
  if (planned.error) throw planned.error;
  const plannedIds = new Set((planned.data ?? []).map((p) => p.training_id));
  const names = await memberNames(
    client,
    trainings.flatMap((t) => (t.mainTrainerId != null ? [t.mainTrainerId] : []))
  );
  const order = (t: TrainingRow) => {
    const day = WEEKDAYS.indexOf(t.weekday);
    return `${day < 0 ? 9 : day}${time(t.dateFrom) ?? '99:99'}`;
  };
  return {
    trainings: [...trainings]
      .sort((a, b) => order(a).localeCompare(order(b)) || a.id - b.id)
      .map((t) => ({
        id: t.id,
        title: t.title,
        section: t.section?.trim() || null,
        weekday: t.weekday,
        start: time(t.dateFrom),
        end: time(t.dateTo),
        ageFrom: t.ageFrom ?? null,
        ageTo: t.ageTo ?? null,
        mainTrainer: t.mainTrainerId != null ? names.get(t.mainTrainerId) || null : null,
        inTrainingPlan: plannedIds.has(t.id)
      }))
  };
}

interface LogRow {
  date: string;
  trainingId: number | null;
  memberId: number | null;
  trainerRole: 'attendee' | 'main_trainer' | 'assistant' | null;
}

async function getAttendance({ client, now }: ToolContext, args: Args) {
  const range = dateRange(args, addDays(zurichToday(now), -27), 28);
  const trainingIds = optionalIds(args, 'training_ids');
  const memberId = optionalId(args, 'member_id');
  const withNames = optionalBoolean(args, 'names') ?? true;

  const logs = await fetchAllRows<LogRow>((a, b) => {
    let q = client
      .from('logs')
      .select('date, trainingId, memberId, trainerRole')
      .gte('date', range.from)
      .lte('date', range.to)
      .not('memberId', 'is', null);
    if (trainingIds) q = q.in('trainingId', trainingIds);
    if (memberId != null) q = q.eq('memberId', memberId);
    return q.order('date').order('trainingId').order('memberId').range(a, b).returns<LogRow[]>();
  });
  if (logs.length > MAX_ATTENDANCE_ROWS) {
    throw new ToolInputError(
      `More than ${MAX_ATTENDANCE_ROWS} check-ins in this period: ask for a shorter period or fewer trainings.`
    );
  }

  const trainings = new Map((await loadTrainings(client)).map((t) => [t.id, t]));
  const names = await memberNames(
    client,
    logs.flatMap((l) => (l.memberId != null ? [l.memberId] : []))
  );

  const sessions = new Map<
    string,
    {
      date: string;
      trainingId: number | null;
      title: string | null;
      count: number;
      attendees?: { memberId: number; name: string; role: string }[];
    }
  >();
  const totals = new Map<number, number>();
  for (const l of logs) {
    if (l.memberId == null) continue;
    const key = `${l.date}|${l.trainingId}`;
    let s = sessions.get(key);
    if (!s) {
      s = {
        date: l.date,
        trainingId: l.trainingId,
        title: l.trainingId != null ? (trainings.get(l.trainingId)?.title ?? null) : null,
        count: 0,
        ...(withNames ? { attendees: [] } : {})
      };
      sessions.set(key, s);
    }
    s.count += 1;
    s.attendees?.push({
      memberId: l.memberId,
      name: names.get(l.memberId) ?? '',
      role: l.trainerRole ?? 'attendee'
    });
    totals.set(l.memberId, (totals.get(l.memberId) ?? 0) + 1);
  }

  return {
    from: range.from,
    to: range.to,
    timezone: 'Europe/Zurich',
    sessions: [...sessions.values()],
    members: [...totals.entries()]
      .map(([id, count]) => ({ memberId: id, name: names.get(id) ?? '', count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'de'))
  };
}

interface MemberRow extends NameRow {
  membership_status: MembershipStatus | null;
  labels: unknown;
  birthday: string | null;
}

const MEMBER_COLUMNS = 'id, firstname, lastname, membership_status, labels, birthday';

function birthYear(birthday: string | null): number | null {
  const m = /^(\d{4})-\d{2}-\d{2}/.exec(birthday ?? '');
  return m ? Number(m[1]) : null;
}

function labels(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((l): l is string => typeof l === 'string') : [];
}

function memberSummary(m: MemberRow) {
  return {
    memberId: m.id,
    firstname: m.firstname?.trim() ?? '',
    lastname: m.lastname?.trim() ?? '',
    status: m.membership_status ?? null,
    groups: labels(m.labels),
    birthYear: birthYear(m.birthday)
  };
}

async function searchMembers({ client }: ToolContext, args: Args) {
  const query = optionalString(args, 'query') ?? '';
  const group = optionalString(args, 'group');
  const status = args.status;
  let statuses: MembershipStatus[] | undefined;
  if (status != null) {
    if (
      !Array.isArray(status) ||
      status.some((s) => !MEMBERSHIP_STATUSES.includes(s as MembershipStatus))
    ) {
      throw new ToolInputError(`status must be a list of: ${MEMBERSHIP_STATUSES.join(', ')}`);
    }
    statuses = status as MembershipStatus[];
  }
  const limit = optionalId(args, 'limit') ?? 50;
  if (limit > 500) throw new ToolInputError('limit must be at most 500');

  // Every word in the first or last name; PostgREST's filter syntax only
  // ever sees letters, digits, spaces, hyphens and apostrophes
  const words = query
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5);
  let q = client.from('members').select(MEMBER_COLUMNS).is('archivedAt', null);
  for (const w of words) q = q.or(`firstname.ilike.*${w}*,lastname.ilike.*${w}*`);
  if (statuses) q = q.in('membership_status', statuses);
  if (group) q = q.contains('labels', JSON.stringify([group]));
  const { data, error } = await q
    .order('lastname')
    .order('firstname')
    .limit(limit + 1)
    .returns<MemberRow[]>();
  if (error) throw error;
  const rows = data ?? [];
  return {
    members: rows.slice(0, limit).map(memberSummary),
    more: rows.length > limit
  };
}

interface GradeRow {
  section: string | null;
  grade: string | null;
  examDate: string | null;
}

async function getMember({ client, now }: ToolContext, args: Args) {
  const memberId = requiredId(args, 'member_id');
  const range = dateRange(args, addDays(zurichToday(now), -364), 365);

  const { data: member, error } = await client
    .from('members')
    .select(MEMBER_COLUMNS)
    .eq('id', memberId)
    .maybeSingle<MemberRow>();
  if (error) throw error;
  if (!member) throw new ToolInputError('No member with this id (or not visible to you).');

  const [lists, logs, grades, eventLogs, trainings] = await Promise.all([
    client
      .from('participants')
      .select('trainingId')
      .eq('memberId', memberId)
      .returns<{ trainingId: number }[]>(),
    fetchAllRows<LogRow>((a, b) =>
      client
        .from('logs')
        .select('date, trainingId, memberId, trainerRole')
        .eq('memberId', memberId)
        .gte('date', range.from)
        .lte('date', range.to)
        .order('date')
        .range(a, b)
        .returns<LogRow[]>()
    ),
    client
      .from('member_grades')
      .select('section, grade, examDate')
      .eq('memberId', memberId)
      .order('examDate')
      .returns<GradeRow[]>(),
    client
      .from('event_logs')
      .select('eventId, isCoach')
      .eq('memberId', memberId)
      .returns<{ eventId: number; isCoach: boolean | null }[]>(),
    loadTrainings(client)
  ]);
  for (const r of [lists, grades, eventLogs]) if (r.error) throw r.error;
  const titles = new Map(trainings.map((t) => [t.id, t.title]));

  const perTraining = new Map<
    number,
    { trainingId: number; title: string | null; count: number; asTrainer: number; last: string }
  >();
  for (const l of logs) {
    if (l.trainingId == null) continue;
    let t = perTraining.get(l.trainingId);
    if (!t) {
      t = {
        trainingId: l.trainingId,
        title: titles.get(l.trainingId) ?? null,
        count: 0,
        asTrainer: 0,
        last: l.date
      };
      perTraining.set(l.trainingId, t);
    }
    t.count += 1;
    if (l.trainerRole === 'main_trainer' || l.trainerRole === 'assistant') t.asTrainer += 1;
    if (l.date > t.last) t.last = l.date;
  }

  // Events in the period the member was checked in at
  const eventIds = [...new Set((eventLogs.data ?? []).map((e) => e.eventId))];
  const events = await byIds<{ id: number; title: string; date: string; date_to: string | null }>(
    eventIds,
    (chunk) =>
      client
        .from('events')
        .select('id, title, date, date_to')
        .in('id', chunk)
        .lte('date', range.to)
        .or(endsOnOrAfter(range.from))
        .returns<{ id: number; title: string; date: string; date_to: string | null }[]>()
  );
  const coached = new Set((eventLogs.data ?? []).filter((e) => e.isCoach).map((e) => e.eventId));

  return {
    member: memberSummary(member),
    trainingLists: (lists.data ?? []).map((p) => ({
      trainingId: p.trainingId,
      title: titles.get(p.trainingId) ?? null
    })),
    grades: (grades.data ?? []).map((g) => ({
      section: g.section,
      grade: g.grade,
      date: g.examDate
    })),
    attendance: {
      from: range.from,
      to: range.to,
      total: logs.length,
      lastDate: logs.length ? logs[logs.length - 1].date : null,
      perTraining: [...perTraining.values()].sort((a, b) => b.count - a.count)
    },
    events: events
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => ({
        eventId: e.id,
        title: e.title,
        date: e.date,
        dateTo: e.date_to ?? e.date,
        coach: coached.has(e.id)
      }))
  };
}

const EVENT_COLUMNS = 'id, title, date, date_to, all_day, timeFrom, timeTo, location, section';

type EventRow = Omit<ApiEventData, 'registered' | 'attended'>;

interface ParticipantRow {
  eventId: number;
  memberId: number;
  attendanceStatus: string | null;
}

interface EventLogRow {
  eventId: number;
  memberId: number;
  isCoach: boolean | null;
}

async function eventCheckins(client: SupabaseClient, eventIds: number[]) {
  const [participants, logs] = await Promise.all([
    byIds<ParticipantRow>(eventIds, (chunk) =>
      client
        .from('event_participants')
        .select('eventId, memberId, attendanceStatus')
        .in('eventId', chunk)
        .returns<ParticipantRow[]>()
    ),
    byIds<EventLogRow>(eventIds, (chunk) =>
      client
        .from('event_logs')
        .select('eventId, memberId, isCoach')
        .in('eventId', chunk)
        .returns<EventLogRow[]>()
    )
  ]);
  return { participants, logs };
}

/** Counts as api_event_json() makes them: registrations not cancelled, distinct attendees */
function withCounts(
  e: EventRow,
  participants: ParticipantRow[],
  logs: EventLogRow[]
): ApiEventData {
  return {
    ...e,
    registered: participants.filter(
      (p) => p.eventId === e.id && (p.attendanceStatus ?? 'registered') !== 'cancelled'
    ).length,
    attended: new Set(logs.filter((l) => l.eventId === e.id).map((l) => l.memberId)).size
  };
}

async function listEvents({ client, now }: ToolContext, args: Args) {
  const query = parsed(parseEventsQuery(rangeParams(args), now));
  const { data, error } = await client
    .from('events')
    .select(EVENT_COLUMNS)
    .lte('date', query.to)
    .or(endsOnOrAfter(query.from))
    .order('date')
    .order('timeFrom', { nullsFirst: true })
    .order('id')
    .returns<EventRow[]>();
  if (error) throw error;
  const events = data ?? [];
  const { participants, logs } = await eventCheckins(
    client,
    events.map((e) => e.id)
  );
  return buildApiEvents(
    { allowed_origins: [], events: events.map((e) => withCounts(e, participants, logs)) },
    query
  );
}

async function getEventParticipants({ client }: ToolContext, args: Args) {
  const eventId = requiredId(args, 'event_id');
  const attendedOnly = optionalBoolean(args, 'attended_only') ?? false;
  const { data: event, error } = await client
    .from('events')
    .select(EVENT_COLUMNS)
    .eq('id', eventId)
    .maybeSingle<EventRow>();
  if (error) throw error;
  if (!event) throw new ToolInputError('No event with this id (or not visible to you).');
  const { participants, logs } = await eventCheckins(client, [eventId]);

  // As api_event_participants(): registered (not cancelled) or attended
  const byMember = new Map<number, { registered: boolean; attended: boolean; coach: boolean }>();
  const entry = (id: number) => {
    let x = byMember.get(id);
    if (!x) byMember.set(id, (x = { registered: false, attended: false, coach: false }));
    return x;
  };
  for (const p of participants) {
    const x = entry(p.memberId);
    if ((p.attendanceStatus ?? 'registered') !== 'cancelled') x.registered = true;
    if (p.attendanceStatus === 'attended') x.attended = true;
  }
  for (const l of logs) {
    const x = entry(l.memberId);
    x.attended = true;
    if (l.isCoach) x.coach = true;
  }
  const ids = [...byMember.entries()]
    .filter(([, x]) => x.registered || x.attended)
    .map(([id]) => id);
  const members = await byIds<NameRow>(ids, (chunk) =>
    client.from('members').select('id, firstname, lastname').in('id', chunk).returns<NameRow[]>()
  );
  const key = (m: NameRow) =>
    `${(m.lastname ?? '').trim().toLowerCase()}\u0000${(m.firstname ?? '').trim().toLowerCase()}`;
  const list: ApiParticipantData[] = members
    .sort((a, b) => key(a).localeCompare(key(b), 'de') || a.id - b.id)
    .map((m) => ({
      id: m.id,
      firstname: m.firstname?.trim() ?? '',
      lastname: m.lastname?.trim() ?? '',
      ...byMember.get(m.id)!
    }));
  return buildApiEventParticipants(
    {
      allowed_origins: [],
      event: withCounts(event, participants, logs),
      participants: list
    },
    attendedOnly
  );
}

async function getTrainingPlan({ client, now }: ToolContext, args: Args) {
  const trainingIds = optionalIds(args, 'training_ids');
  const query = parsed(
    parseTrainingPlanQuery(
      rangeParams(args, { training: trainingIds?.length ? trainingIds.join(',') : undefined }),
      now
    )
  );
  const [plan, sessions, breaks] = await Promise.all([
    client
      .from('training_plan_trainings')
      .select('training:trainings (id, title, weekday, dateFrom, dateTo, section, mainTrainerId)')
      .returns<{ training: ApiPlanTraining | null }[]>(),
    fetchAllRows<TrainingPlanSession>((a, b) =>
      client
        .from('training_plan_sessions')
        .select('*')
        .gte('date', query.from)
        .lte('date', query.to)
        .order('id')
        .range(a, b)
        .returns<TrainingPlanSession[]>()
    ),
    client
      .from('training_plan_breaks')
      .select('id, title, date_from, date_to, cancels_training')
      .lte('date_from', query.to)
      .gte('date_to', query.from)
      .order('date_from')
      .returns<TrainingPlanBreak[]>()
  ]);
  if (plan.error) throw plan.error;
  if (breaks.error) throw breaks.error;
  const trainings = (plan.data ?? []).flatMap((p) => (p.training ? [p.training] : []));
  const names = await memberNames(client, [
    ...trainings.flatMap((t) => (t.mainTrainerId != null ? [t.mainTrainerId] : [])),
    ...sessions.flatMap((s) => (s.trainer_id != null ? [s.trainer_id] : []))
  ]);
  return buildApiTrainingPlan(
    {
      allowed_origins: [],
      trainings,
      // Notes stay with the planners, as in the API and the mails
      sessions: sessions.map((s) => ({ ...s, notes: null })),
      breaks: breaks.data ?? [],
      trainers: [...names.entries()].map(([id, name]) => ({ id, name }))
    },
    query
  );
}

async function getActivityReport({ client, now, role }: ToolContext, args: Args) {
  if (role !== 'admin') {
    throw new ToolInputError('The activity report (Einsätze) is for admins only.');
  }
  const memberId = optionalId(args, 'member_id');
  const query = parsed(
    parseActivityReportQuery(
      rangeParams(args, { member: memberId != null ? String(memberId) : undefined }),
      now
    )
  );
  let member: NameRow | null = null;
  if (query.memberId != null) {
    const { data, error } = await client
      .from('members')
      .select('id, firstname, lastname')
      .eq('id', query.memberId)
      .maybeSingle<NameRow>();
    if (error) throw error;
    if (!data) throw new ToolInputError('No member with this id.');
    member = data;
  }
  const inputs = await loadActivityReportInputs(client, query.from, query.to);
  return buildApiActivityReport(
    {
      allowed_origins: [],
      member,
      members: inputs.members,
      trainings: inputs.trainings,
      planned_ids: inputs.plannedIds,
      trainer_logs: inputs.trainerLogs,
      held: inputs.held,
      events: inputs.events,
      event_logs: inputs.eventLogs,
      sessions: inputs.sessions,
      breaks: inputs.breaks
    },
    query,
    zurichToday(now)
  );
}

// ----- The tool list -----

interface Tool {
  definition: ToolDefinition;
  run: (ctx: ToolContext, args: Args) => Promise<unknown>;
}

function tool(
  name: string,
  title: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  run: Tool['run']
): Tool {
  return {
    definition: {
      name,
      title,
      description,
      inputSchema: {
        type: 'object',
        properties,
        ...(required.length ? { required } : {}),
        additionalProperties: false
      },
      annotations: {
        title,
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    run
  };
}

const idList = (description: string) => ({
  type: 'array',
  items: { type: 'integer', minimum: 1 },
  description
});

export const TOOLS: readonly Tool[] = [
  tool(
    'list_trainings',
    'List trainings',
    'All trainings of the club with id, title, section (a sport or group of the club), weekday, start and end ' +
      'time, age range, main trainer and whether the training plan covers it. Use it to find ' +
      'training ids, e.g. for "Kindertraining".',
    {},
    [],
    listTrainings
  ),
  tool(
    'get_attendance',
    'Training attendance',
    'Who was checked in at trainings in a period: per date and training the attendees with ' +
      'their role (attendee, main_trainer, assistant), plus how often each member came. ' +
      'Defaults to the last four weeks; at most 366 days. Filter by training_ids and/or ' +
      'member_id; names=false gives counts only (for long periods).',
    {
      from: dateProperty('First date, YYYY-MM-DD (default: 27 days ago)'),
      to: dateProperty('Last date, inclusive (default: today, or 4 weeks from from)'),
      training_ids: idList('Only these trainings (ids from list_trainings)'),
      member_id: { type: 'integer', minimum: 1, description: 'Only this member' },
      names: {
        type: 'boolean',
        description: 'List the attendees per date (default true); false: counts only'
      }
    },
    [],
    getAttendance
  ),
  tool(
    'search_members',
    'Search members',
    'Find members by name (every word must match the first or last name), membership ' +
      'status and group (Webling label). Returns id, name, status, groups and birth year, ' +
      'never contact data. Archived trial candidates are left out.',
    {
      query: { type: 'string', description: 'Name or part of it, e.g. "Muster" or "Anna M"' },
      status: {
        type: 'array',
        items: { type: 'string', enum: MEMBERSHIP_STATUSES },
        description: 'Only these statuses'
      },
      group: { type: 'string', description: 'Only members with this group (exact label)' },
      limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Default 50' }
    },
    [],
    searchMembers
  ),
  tool(
    'get_member',
    'Member details',
    'One member: status, groups, birth year, the trainings they are listed for, their ' +
      'grades (belts), their attendance per training in a period (default: the last 365 ' +
      'days) and the events they were at in it. No contact data.',
    {
      member_id: { type: 'integer', minimum: 1, description: 'Id from search_members' },
      from: dateProperty('First date of the attendance period'),
      to: dateProperty('Last date of the attendance period, inclusive')
    },
    ['member_id'],
    getMember
  ),
  tool(
    'list_events',
    'List events',
    'Events (competitions, camps, courses …) overlapping a period, with date, last day, ' +
      'times, place, section and how many registered and attended. Default: from 90 days ' +
      'ago for 180 days; at most 366 days.',
    {
      from: dateProperty('First date, YYYY-MM-DD'),
      to: dateProperty('Last date, inclusive')
    },
    [],
    listEvents
  ),
  tool(
    'get_event_participants',
    'Event participants',
    'Who registered for or attended one event, with registered, attended and coach.',
    {
      event_id: { type: 'integer', minimum: 1, description: 'Id from list_events' },
      attended_only: { type: 'boolean', description: 'Only who attended (default false)' }
    },
    ['event_id'],
    getEventParticipants
  ),
  tool(
    'get_training_plan',
    'Training plan',
    'The training plan: per planned training and date who leads it (after substitutes and ' +
      'swaps), the topic, whether it is cancelled and why, and the holidays. Default: today ' +
      'for 8 weeks; at most 366 days. Planning notes are not included.',
    {
      from: dateProperty('First date (default today)'),
      to: dateProperty('Last date, inclusive'),
      training_ids: idList('Only these trainings')
    },
    [],
    getTrainingPlan
  ),
  tool(
    'get_activity_report',
    'Activity report (Einsätze)',
    'Admins only. The Einsätze report as on the admin page: per person trainings led as ' +
      'main trainer and as assistant and coaching days at events, the trainings and events ' +
      'behind them, and planned dates checked in without a main trainer. Default: this ' +
      'calendar year; at most 366 days. member_id: one person only.',
    {
      from: dateProperty('First date (default 1 January this year)'),
      to: dateProperty('Last date, inclusive (default 31 December)'),
      member_id: { type: 'integer', minimum: 1, description: 'Only this person' }
    },
    [],
    getActivityReport
  )
];

function text(value: unknown, isError = false): ToolResult {
  return {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
    ...(isError ? { isError } : {})
  };
}

/** Tools that belong to a module (the database closes its tables too) */
export const TOOL_MODULES: Record<string, ModuleId> = {
  get_training_plan: 'trainingPlan'
};

/** The tools for one request, run with the person's client */
export function toolHost(ctx: ToolContext): ToolHost {
  const offered = TOOLS.filter((t) => {
    const id = TOOL_MODULES[t.definition.name];
    return !id || ctx.modules?.[id] !== false;
  });
  const byName = new Map(offered.map((t) => [t.definition.name, t]));
  return {
    list: () => offered.map((t) => t.definition),
    call: (name, args) => {
      const t = byName.get(name);
      if (!t) return null;
      return t.run(ctx, args).then(
        (result) => text(result),
        (e: unknown) => {
          if (e instanceof ToolInputError) return text(e.message, true);
          throw e;
        }
      );
    }
  };
}
