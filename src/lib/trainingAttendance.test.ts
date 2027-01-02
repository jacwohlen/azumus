import { describe, expect, it } from 'vitest';
import {
  buildAttendanceOverview,
  parseAttendancePeriod,
  periodStart,
  type AttendanceLog
} from './trainingAttendance.ts';

const people = [
  { id: 1, firstname: 'Lena', lastname: 'Muster' },
  { id: 2, firstname: 'Tim', lastname: 'Beispiel' },
  { id: 3, firstname: 'Mia', lastname: 'Probe' },
  { id: 4, firstname: 'Noah', lastname: 'Test' }
];

function log(
  date: string,
  memberId: number,
  trainerRole: AttendanceLog['trainerRole'] = 'attendee'
) {
  return { date, memberId, trainerRole };
}

describe('buildAttendanceOverview', () => {
  const logs = [
    log('2026-12-01', 1),
    log('2026-12-01', 2, 'main_trainer'),
    log('2026-12-08', 1),
    log('2026-12-08', 2, 'assistant'),
    log('2026-12-15', 1),
    log('2026-12-15', 4)
  ];

  it('counts the dates per person out of the sessions held, most frequent first', () => {
    const o = buildAttendanceOverview(logs, people, [1, 2, 3]);
    expect(o.sessions).toBe(3);
    expect(o.persons).toBe(3);
    expect(o.average).toBe(2);
    expect(o.rows.map((r) => [r.id, r.rank, r.attended])).toEqual([
      [1, 1, 3],
      [2, 2, 2],
      [4, 3, 1],
      [3, 4, 0]
    ]);
    expect(o.rows[0].share).toBe(1);
    expect(o.rows[0].lastDate).toBe('2026-12-15');
  });

  it('counts trainer dates and marks who is not on the list', () => {
    const o = buildAttendanceOverview(logs, people, [1, 2, 3]);
    const byId = new Map(o.rows.map((r) => [r.id, r]));
    expect(byId.get(2)!.asTrainer).toBe(2);
    expect(byId.get(1)!.asTrainer).toBe(0);
    expect(byId.get(4)!.onList).toBe(false);
    expect(byId.get(3)).toMatchObject({ attended: 0, share: 0, lastDate: null, onList: true });
  });

  it('shares a rank on a tie and sorts ties by name', () => {
    const o = buildAttendanceOverview(
      [
        log('2026-12-01', 1),
        log('2026-12-01', 2),
        log('2026-12-08', 1),
        log('2026-12-08', 2),
        log('2026-12-15', 4)
      ],
      people,
      []
    );
    expect(o.rows.map((r) => [r.lastname, r.rank])).toEqual([
      ['Beispiel', 1],
      ['Muster', 1],
      ['Test', 3]
    ]);
  });

  it('counts a person checked in twice on one date once', () => {
    const o = buildAttendanceOverview([log('2026-12-01', 1), log('2026-12-01', 1)], people, []);
    expect(o.rows[0].attended).toBe(1);
    expect(o.average).toBe(1);
  });

  it('has no sessions without check-ins', () => {
    const o = buildAttendanceOverview([], people, [1]);
    expect(o).toMatchObject({ sessions: 0, average: 0, persons: 0 });
    expect(o.rows[0]).toMatchObject({ id: 1, attended: 0, share: 0 });
  });
});

describe('attendance periods', () => {
  const today = new Date(2027, 0, 2);

  it('starts each period on the right day', () => {
    expect(periodStart('3m', today)).toBe('2026-10-03');
    expect(periodStart('12m', today)).toBe('2026-01-03');
    expect(periodStart('year', today)).toBe('2027-01-01');
    expect(periodStart('all', today)).toBeNull();
  });

  it('falls back to 12 months for an unknown period', () => {
    expect(parseAttendancePeriod(null)).toBe('12m');
    expect(parseAttendancePeriod('week')).toBe('12m');
    expect(parseAttendancePeriod('all')).toBe('all');
  });
});
