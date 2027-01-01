import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MAX_ATTENDANCE_ROWS, TOOLS, TOOL_MODULES, toolHost, type ToolContext } from './tools';
import { modulesFrom } from '#lib/modules.ts';

type Row = Record<string, unknown>;
type Call = { table: string; method: string; args: unknown[] };

/**
 * A stand-in for the Supabase client: from(table) returns a chainable
 * builder that records every call and answers with the table's rows
 * (filters are not applied, except range() for paging and maybeSingle())
 */
function fakeClient(tables: Record<string, Row[]>) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      let rows = tables[table] ?? [];
      const builder: Record<string, unknown> = {};
      const chain = new Proxy(builder, {
        get(_, method: string) {
          if (method === 'then') {
            return (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
          }
          if (method === 'maybeSingle') {
            return () => Promise.resolve({ data: rows[0] ?? null, error: null });
          }
          return (...args: unknown[]) => {
            calls.push({ table, method, args });
            if (method === 'range') rows = rows.slice(args[0] as number, (args[1] as number) + 1);
            return chain;
          };
        }
      });
      return chain;
    }
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const now = new Date('2026-12-22T12:00:00Z');

async function run(
  name: string,
  args: Record<string, unknown>,
  tables: Record<string, Row[]> = {},
  role: ToolContext['role'] = 'trainer'
) {
  const { client, calls } = fakeClient(tables);
  const result = await toolHost({ client, role, now }).call(name, args)!;
  const text = result.content[0].text;
  return { result, text, json: result.isError ? null : JSON.parse(text), calls };
}

describe('the tool list', () => {
  it('has read-only tools with closed input schemas', () => {
    expect(TOOLS.map((t) => t.definition.name)).toEqual([
      'list_trainings',
      'get_attendance',
      'search_members',
      'get_member',
      'list_events',
      'get_event_participants',
      'get_training_plan',
      'get_activity_report'
    ]);
    for (const { definition } of TOOLS) {
      expect(definition.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(definition.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
    }
  });

  it('answers null for an unknown tool', () => {
    const { client } = fakeClient({});
    expect(toolHost({ client, role: 'admin', now }).call('drop_tables', {})).toBeNull();
  });

  it('leaves out the tools of a module the club switched off', () => {
    const { client } = fakeClient({});
    const host = toolHost({ client, role: 'admin', now, modules: modulesFrom(['trainingPlan']) });
    const names = host.list().map((d) => d.name);
    expect(names).not.toContain('get_training_plan');
    expect(names).toContain('list_trainings');
    expect(host.call('get_training_plan', {})).toBeNull();
    for (const name of Object.keys(TOOL_MODULES)) {
      expect(
        TOOLS.some((t) => t.definition.name === name),
        name
      ).toBe(true);
    }
  });
});

describe('arguments', () => {
  it('tells the model what is wrong instead of failing', async () => {
    for (const [name, args, message] of [
      ['get_member', {}, 'member_id is required'],
      ['get_member', { member_id: -3 }, 'member_id must be an id'],
      ['get_attendance', { from: '2026-13-01' }, 'from must be a date'],
      ['get_attendance', { from: '2026-01-01', to: '2027-06-01' }, 'at most 366 days'],
      ['get_attendance', { training_ids: '26' }, 'training_ids must be a list'],
      ['search_members', { status: ['vip'] }, 'status must be a list'],
      ['search_members', { limit: 501 }, 'limit must be at most 500'],
      ['get_event_participants', { attended_only: 'yes', event_id: 1 }, 'attended_only must be']
    ] as const) {
      const { result, text } = await run(name, args);
      expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
      expect(text).toContain(message);
    }
  });
});

describe('search_members', () => {
  it('matches every word in first or last name, safe for the filter syntax', async () => {
    const { calls } = await run('search_members', { query: 'Anna, M*(x)' });
    const ors = calls.filter((c) => c.method === 'or').map((c) => c.args[0]);
    expect(ors).toEqual([
      'firstname.ilike.*Anna*,lastname.ilike.*Anna*',
      'firstname.ilike.*M*,lastname.ilike.*M*',
      'firstname.ilike.*x*,lastname.ilike.*x*'
    ]);
    expect(calls).toContainEqual({ table: 'members', method: 'is', args: ['archivedAt', null] });
  });

  it('gives names, status, groups and birth year, never contact data', async () => {
    const { json, calls } = await run(
      'search_members',
      { limit: 1 },
      {
        members: [
          {
            id: 7,
            firstname: ' Anna ',
            lastname: 'Muster',
            membership_status: 'active',
            labels: ['Judo', 3],
            birthday: '2014-05-02'
          },
          { id: 8, firstname: 'Beni', lastname: 'Beispiel' }
        ]
      }
    );
    expect(json).toEqual({
      members: [
        {
          memberId: 7,
          firstname: 'Anna',
          lastname: 'Muster',
          status: 'active',
          groups: ['Judo'],
          birthYear: 2014
        }
      ],
      more: true
    });
    const select = calls.find((c) => c.method === 'select')!.args[0] as string;
    expect(select).not.toMatch(/email|mobile|notes|img|license/);
  });
});

describe('get_attendance', () => {
  const tables = {
    logs: [
      { date: '2026-12-07', trainingId: 28, memberId: 1, trainerRole: 'main_trainer' },
      { date: '2026-12-07', trainingId: 28, memberId: 2, trainerRole: 'attendee' },
      { date: '2026-12-14', trainingId: 28, memberId: 2, trainerRole: 'attendee' }
    ],
    trainings: [{ id: 28, title: 'Judo Kinder', weekday: 'Monday' }],
    members: [
      { id: 1, firstname: 'Anna', lastname: 'Muster' },
      { id: 2, firstname: 'Beni', lastname: 'Beispiel' }
    ]
  };

  it('lists per date who came, and how often each member came', async () => {
    const { json } = await run('get_attendance', { training_ids: [28] }, tables);
    expect(json.from).toBe('2026-11-25');
    expect(json.to).toBe('2026-12-22');
    expect(json.sessions[0]).toEqual({
      date: '2026-12-07',
      trainingId: 28,
      title: 'Judo Kinder',
      count: 2,
      attendees: [
        { memberId: 1, name: 'Anna Muster', role: 'main_trainer' },
        { memberId: 2, name: 'Beni Beispiel', role: 'attendee' }
      ]
    });
    expect(json.members).toEqual([
      { memberId: 2, name: 'Beni Beispiel', count: 2 },
      { memberId: 1, name: 'Anna Muster', count: 1 }
    ]);
  });

  it('gives counts only when asked', async () => {
    const { json } = await run('get_attendance', { names: false }, tables);
    expect(json.sessions[0]).not.toHaveProperty('attendees');
  });

  it('asks for a shorter period when there are too many check-ins', async () => {
    const logs = Array.from({ length: MAX_ATTENDANCE_ROWS + 1 }, (_, i) => ({
      date: '2026-12-07',
      trainingId: 28,
      memberId: i + 1,
      trainerRole: 'attendee'
    }));
    const { result, text } = await run('get_attendance', {}, { ...tables, logs });
    expect(result.isError).toBe(true);
    expect(text).toContain('shorter period');
  });
});

describe('get_training_plan', () => {
  it('builds the plan as the API does, without the planners’ notes', async () => {
    const { json } = await run(
      'get_training_plan',
      { from: '2026-12-21', to: '2026-12-27' },
      {
        training_plan_trainings: [
          {
            training: {
              id: 26,
              title: 'Judo Randori',
              weekday: 'Wednesday',
              dateFrom: '20:00',
              dateTo: '21:30',
              section: 'Judo',
              mainTrainerId: 1
            }
          }
        ],
        training_plan_sessions: [
          {
            id: 1,
            training_id: 26,
            date: '2026-12-23',
            trainer_id: 2,
            topic: 'Uchi-mata',
            cancelled: false,
            notes: 'secret'
          }
        ],
        training_plan_breaks: [],
        members: [
          { id: 1, firstname: 'Anna', lastname: 'Muster' },
          { id: 2, firstname: 'Beni', lastname: 'Beispiel' }
        ]
      }
    );
    expect(json.sessions).toEqual([
      expect.objectContaining({
        date: '2026-12-23',
        trainingId: 26,
        trainer: 'Beni Beispiel',
        topic: 'Uchi-mata',
        cancelled: false
      })
    ]);
    expect(JSON.stringify(json)).not.toContain('secret');
  });
});

describe('get_event_participants', () => {
  it('lists who registered or attended, as the API', async () => {
    const { json } = await run(
      'get_event_participants',
      { event_id: 5 },
      {
        events: [
          { id: 5, title: 'Sommerlager', date: '2026-07-06', date_to: '2026-07-10', all_day: true }
        ],
        event_participants: [
          { eventId: 5, memberId: 1, attendanceStatus: 'registered' },
          { eventId: 5, memberId: 2, attendanceStatus: 'cancelled' },
          { eventId: 5, memberId: 3, attendanceStatus: 'cancelled' }
        ],
        event_logs: [
          { eventId: 5, memberId: 1, isCoach: true },
          { eventId: 5, memberId: 3, isCoach: false }
        ],
        members: [
          { id: 1, firstname: 'Anna', lastname: 'Muster' },
          { id: 3, firstname: 'Carla', lastname: 'Aebi' }
        ]
      }
    );
    expect(json.event).toMatchObject({ id: 5, registered: 1, attended: 2, dateTo: '2026-07-10' });
    expect(json.participants).toEqual([
      {
        memberId: 3,
        firstname: 'Carla',
        lastname: 'Aebi',
        registered: false,
        attended: true,
        coach: false
      },
      {
        memberId: 1,
        firstname: 'Anna',
        lastname: 'Muster',
        registered: true,
        attended: true,
        coach: true
      }
    ]);
  });
});

describe('get_activity_report', () => {
  it('is for admins only', async () => {
    const { result, text } = await run('get_activity_report', {}, {}, 'trainer');
    expect(result.isError).toBe(true);
    expect(text).toContain('admins only');
  });

  it('computes the report for an admin', async () => {
    const { json } = await run(
      'get_activity_report',
      { from: '2026-01-01', to: '2026-12-31' },
      {
        logs: [{ date: '2026-03-04', trainingId: 26, memberId: 1, trainerRole: 'main_trainer' }],
        view_logs_summary: [
          {
            date: '2026-03-04',
            trainingId: 26,
            count: 10,
            mainTrainerCount: 1,
            totalTrainerCount: 1,
            hasLessonPlan: false
          }
        ],
        trainings: [{ id: 26, title: 'Judo Randori', section: 'Judo', weekday: 'Wednesday' }],
        members: [{ id: 1, firstname: 'Anna', lastname: 'Muster' }]
      },
      'admin'
    );
    expect(json.people).toEqual([
      {
        memberId: 1,
        firstname: 'Anna',
        lastname: 'Muster',
        mainTrainer: 1,
        assistant: 0,
        coachingDays: 0
      }
    ]);
  });
});
