import type { TrainerRole } from './models.ts';

/** The periods a training's attendance overview can show */
export const ATTENDANCE_PERIODS = ['3m', '12m', 'year', 'all'] as const;
export type AttendancePeriod = (typeof ATTENDANCE_PERIODS)[number];
export const DEFAULT_ATTENDANCE_PERIOD: AttendancePeriod = '12m';

export function parseAttendancePeriod(value: string | null): AttendancePeriod {
  return (ATTENDANCE_PERIODS as readonly string[]).includes(value ?? '')
    ? (value as AttendancePeriod)
    : DEFAULT_ATTENDANCE_PERIOD;
}

function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** First day (inclusive, YYYY-MM-DD) of a period, or null for all check-ins */
export function periodStart(period: AttendancePeriod, today: Date): string | null {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  switch (period) {
    case '3m':
      d.setMonth(d.getMonth() - 3);
      d.setDate(d.getDate() + 1);
      return isoDate(d);
    case '12m':
      d.setFullYear(d.getFullYear() - 1);
      d.setDate(d.getDate() + 1);
      return isoDate(d);
    case 'year':
      return `${d.getFullYear()}-01-01`;
    case 'all':
      return null;
  }
}

/** One check-in of the training, as `logs` holds it */
export interface AttendanceLog {
  date: string;
  memberId: number;
  trainerRole: TrainerRole | null;
}

export interface AttendancePerson {
  id: number;
  firstname: string;
  lastname: string;
}

export interface AttendanceRow extends AttendancePerson {
  /** Place by dates attended, shared on a tie (1, 2, 2, 4) */
  rank: number;
  /** Dates attended, in any role */
  attended: number;
  /** Of those, as main trainer or assistant */
  asTrainer: number;
  /** Share of the sessions held in the period, 0 to 1 */
  share: number;
  /** Last date attended, null if never in the period */
  lastDate: string | null;
  /** On the training's participant list */
  onList: boolean;
}

export interface AttendanceOverview {
  /** Dates with at least one check-in */
  sessions: number;
  /** Average check-ins per session, rounded to one decimal */
  average: number;
  /** Persons who came at least once */
  persons: number;
  rows: AttendanceRow[];
}

/**
 * Who came how often to one training: per person the dates attended out of
 * the sessions held (a date counts as held once anyone was checked in),
 * most frequent first. Persons on the participant list who never came in
 * the period are listed with 0, so the trainer sees them too.
 */
export function buildAttendanceOverview(
  logs: AttendanceLog[],
  people: AttendancePerson[],
  listIds: number[]
): AttendanceOverview {
  const dates = new Set<string>();
  const perMember = new Map<number, { dates: Set<string>; trainer: Set<string> }>();
  for (const log of logs) {
    dates.add(log.date);
    let entry = perMember.get(log.memberId);
    if (!entry) {
      entry = { dates: new Set(), trainer: new Set() };
      perMember.set(log.memberId, entry);
    }
    entry.dates.add(log.date);
    if (log.trainerRole === 'main_trainer' || log.trainerRole === 'assistant') {
      entry.trainer.add(log.date);
    }
  }

  const onList = new Set(listIds);
  const byId = new Map(people.map((p) => [p.id, p]));
  const ids = new Set([...perMember.keys(), ...listIds]);
  const sessions = dates.size;

  const rows: AttendanceRow[] = [];
  for (const id of ids) {
    const person = byId.get(id);
    if (!person) continue;
    const entry = perMember.get(id);
    const attended = entry?.dates.size ?? 0;
    rows.push({
      ...person,
      rank: 0,
      attended,
      asTrainer: entry?.trainer.size ?? 0,
      share: sessions > 0 ? attended / sessions : 0,
      lastDate: entry ? [...entry.dates].sort().at(-1)! : null,
      onList: onList.has(id)
    });
  }

  rows.sort(
    (a, b) =>
      b.attended - a.attended ||
      a.lastname.localeCompare(b.lastname, 'de') ||
      a.firstname.localeCompare(b.firstname, 'de')
  );

  rows.forEach((row, i) => {
    row.rank = i > 0 && rows[i - 1].attended === row.attended ? rows[i - 1].rank : i + 1;
  });

  const checkIns = [...perMember.values()].reduce((n, e) => n + e.dates.size, 0);
  return {
    sessions,
    average: sessions > 0 ? Math.round((checkIns / sessions) * 10) / 10 : 0,
    persons: perMember.size,
    rows
  };
}
