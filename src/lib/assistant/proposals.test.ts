import { describe, expect, it } from 'vitest';
import {
  cleanDate,
  cleanEmail,
  cleanName,
  cleanPhone,
  cleanPartialDate,
  cleanText,
  cleanTime,
  isIsoDate,
  sanitizeAttendance,
  sanitizeEvents,
  sanitizeGrades,
  sanitizeLessonPlan,
  sanitizeMembers,
  sanitizeProposal,
  sanitizeTrainingPlan
} from './proposals';

describe('cleaning values', () => {
  it('collapses whitespace, strips invisible characters and caps the length', () => {
    expect(cleanText('  Lena \t Müller​ ', 100)).toBe('Lena Müller');
    expect(cleanText('abc‮def', 100)).toBe('abc def');
    expect(cleanText('x'.repeat(20), 5)).toBe('xxxxx');
    expect(cleanText(42, 10)).toBe('');
  });

  it('keeps lines only where asked', () => {
    expect(cleanText('a\nb', 10)).toBe('a b');
    expect(cleanText('a\r\n\n\n\nb', 10, true)).toBe('a\n\nb');
  });

  it('drops spreadsheet formula prefixes', () => {
    expect(cleanText('=HYPERLINK("x")', 100)).toBe('HYPERLINK("x")');
    expect(cleanText('= =1+1', 100)).toBe('1+1');
    expect(cleanText('=\u200b=HYPERLINK(1)', 100)).toBe('HYPERLINK(1)');
    expect(cleanText('-2+3', 100)).toBe('2+3');
    expect(cleanText('Muster =1', 100)).toBe('Muster =1');
    expect(cleanName('@Lena <b>Müller</b>')).toBe('Lena bMüller/b');
  });

  it('accepts only real dates', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-31')).toBe(false);
    expect(isIsoDate('1850-01-01')).toBe(false);
    expect(cleanDate('2026-02-31')).toBe('');
    expect(cleanDate('05.03.2024')).toBe('2024-03-05');
    expect(cleanDate('5.1.26')).toBe('2026-01-05');
    expect(cleanDate('2026-1-5 00:00:00')).toBe('2026-01-05');
    expect(cleanDate('Mo, 05.01.2026')).toBe('2026-01-05');
    expect(cleanDate('31.02.2026')).toBe('');
    expect(cleanDate('KW')).toBe('');
    expect(cleanDate('morgen')).toBe('');
    expect(cleanDate(null)).toBe('');
  });

  it('keeps partial grading dates', () => {
    expect(cleanPartialDate('2019')).toBe('2019');
    expect(cleanPartialDate('2019-06')).toBe('2019-06');
    expect(cleanPartialDate('2019-13')).toBe('');
    expect(cleanPartialDate('2019-06-12')).toBe('2019-06-12');
  });

  it('normalises times', () => {
    expect(cleanTime('8.30')).toBe('08:30');
    expect(cleanTime('18:00')).toBe('18:00');
    expect(cleanTime('25:00')).toBe('');
    expect(cleanTime('abends')).toBe('');
  });
});

const ladder = [
  { section: 'Judo', grade: '6. Kyu' },
  { section: 'Judo', grade: '5.5 Kyu' },
  { section: 'Judo', grade: '5. Kyu' },
  { section: 'Aikido', grade: '6. Kyu' }
];

describe('sanitizeGrades', () => {
  it('keeps known grades and drops unknown ones but keeps their wording', () => {
    const result = sanitizeGrades(
      {
        section: 'judo',
        holder: { name: 'Lena Müller', birthday: '2014-02-30' },
        entries: [
          { grade: '5. Kyu', gradeAsWritten: 'Gelbgurt', date: '2019', confidence: 'high' },
          { grade: '9. Dan', gradeAsWritten: '9. Dan', date: 'x', confidence: 'sure' },
          { grade: '', gradeAsWritten: '', beltColor: '' }
        ],
        warnings: ['Seite 2 fehlt', 3],
        injected: 'ignored'
      },
      ladder
    );
    expect(result.section).toBe('Judo');
    expect(result.holder).toEqual({ name: 'Lena Müller', birthday: '' });
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0]).toMatchObject({ grade: '5. Kyu', date: '2019', confidence: 'high' });
    expect(result.entries[1]).toMatchObject({ grade: '', gradeAsWritten: '9. Dan', date: '' });
    expect(result.entries[1].confidence).toBe('medium');
    expect(result.warnings).toEqual(['Seite 2 fehlt']);
    expect(result).not.toHaveProperty('injected');
  });

  it('recognises a section named in a longer text', () => {
    expect(sanitizeGrades({ section: 'Judo (SJV)' }, ladder).section).toBe('Judo');
    expect(sanitizeGrades({ section: 'Budo-Pass' }, ladder).section).toBe('');
  });

  it('survives garbage', () => {
    expect(sanitizeGrades('nonsense', ladder)).toEqual({
      section: '',
      holder: { name: '', birthday: '' },
      entries: [],
      warnings: []
    });
  });
});

describe('sanitizeAttendance', () => {
  it('cleans names, roles and dates and collects all dates', () => {
    const result = sanitizeAttendance({
      dates: ['2026-10-05'],
      entries: [
        { name: ' Lena  Müller ', role: 'main_trainer', dates: ['2026-10-12', '2026-10-12'] },
        { name: '', role: 'attendee' },
        { name: 'Tim', role: 'admin', dates: 'all' }
      ]
    });
    expect(result.entries).toEqual([
      {
        name: 'Lena Müller',
        role: 'main_trainer',
        dates: ['2026-10-12'],
        confidence: 'medium',
        remark: ''
      },
      { name: 'Tim', role: 'attendee', dates: [], confidence: 'medium', remark: '' }
    ]);
    expect(result.dates).toEqual(['2026-10-05', '2026-10-12']);
  });
});

describe('sanitizeTrainingPlan', () => {
  it('accepts only listed training keys and real dates', () => {
    const keys = new Map([['T12', 12]]);
    const result = sanitizeTrainingPlan(
      {
        sessions: [
          {
            date: '2026-01-05',
            training: 't12',
            trainer: 'Beni',
            topic: 'Ukemi',
            cancelled: false
          },
          { date: '2026-01-06', training: 'T99', cancelled: 'yes' },
          { date: 'Januar', training: 'T12' },
          { date: '', training: 'T12', trainer: 'Lara', remark: 'Datum unleserlich' },
          { date: '', training: 'T12' }
        ],
        holidays: [
          { title: 'Sportferien', dateFrom: '2026-02-20', dateTo: '2026-02-07', closed: true },
          { title: '', dateFrom: '2026-03-01' },
          { title: 'Herbstferien', dateFrom: 'unleserlich', dateTo: '', closed: true }
        ]
      },
      keys
    );
    // A session without a readable date stays, for the user to complete
    expect(result.sessions.map((s) => [s.date, s.trainingId, s.cancelled])).toEqual([
      ['2026-01-05', 12, false],
      ['2026-01-06', null, false],
      ['', 12, false]
    ]);
    expect(result.holidays).toEqual([
      { title: 'Sportferien', dateFrom: '2026-02-07', dateTo: '2026-02-20', closed: true },
      { title: 'Herbstferien', dateFrom: '', dateTo: '', closed: true }
    ]);
  });
});

describe('sanitizeLessonPlan', () => {
  it('drops empty sections and items', () => {
    const result = sanitizeLessonPlan({
      date: '2026-10-05',
      title: 'Ukemi',
      sections: [
        { heading: 'Aufwärmen', items: ['Laufen', '', 7] },
        { heading: '', items: [] }
      ]
    });
    expect(result.sections).toEqual([{ heading: 'Aufwärmen', items: ['Laufen'] }]);
  });
});

describe('sanitizeEvents', () => {
  it('keeps events with a title and checks dates and times', () => {
    const result = sanitizeEvents({
      events: [
        {
          title: 'Kids Cup',
          date: '2026-11-14',
          dateTo: '2026-11-13',
          timeFrom: '9.00',
          timeTo: 'abends',
          description: 'Anmeldung\nbis Ende Oktober'
        },
        { title: '', date: '2026-11-15' }
      ]
    });
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      date: '2026-11-14',
      dateTo: '',
      timeFrom: '09:00',
      timeTo: '',
      description: 'Anmeldung\nbis Ende Oktober'
    });
  });
});

describe('sanitizeProposal', () => {
  it('dispatches by kind', () => {
    expect(sanitizeProposal('events', { events: [] })).toEqual({ events: [], warnings: [] });
    expect(sanitizeProposal('training_plan', null)).toEqual({
      sessions: [],
      holidays: [],
      warnings: []
    });
  });
});

describe('sanitizeMembers', () => {
  it('cleans names, dates, contacts and groups', () => {
    const result = sanitizeMembers({
      members: [
        {
          firstname: ' Lena ',
          lastname: 'Müller<script>',
          birthday: '04.03.2014',
          email: 'mailto:Lena.Mueller@Example.CH ',
          mobile: '=079 123 45 67 (Mutter)',
          licenseNumber: '12 34-56',
          groups: ['Kids', 'Kids', '=SUM(A1)', ''],
          confidence: 'sure',
          remark: 'x',
          extra: 'dropped'
        },
        { firstname: '', lastname: '' }
      ],
      warnings: ['2 Kopfzeilen weggelassen']
    });
    expect(result).toEqual({
      members: [
        {
          firstname: 'Lena',
          lastname: 'Müllerscript',
          birthday: '2014-03-04',
          email: 'lena.mueller@example.ch',
          mobile: '079 123 45 67',
          licenseNumber: '1234-56',
          groups: ['Kids', 'SUM(A1)'],
          confidence: 'medium',
          remark: 'x'
        }
      ],
      warnings: ['2 Kopfzeilen weggelassen']
    });
  });

  it('keeps only phone characters and plain addresses', () => {
    expect(cleanPhone('+41 79 123 45 67 Natel')).toBe('+41 79 123 45 67');
    expect(cleanEmail('<a@b.ch>')).toBe('a@b.ch');
  });

  it('is reached through sanitizeProposal', () => {
    expect(sanitizeProposal('members', {})).toEqual({ members: [], warnings: [] });
  });
});
