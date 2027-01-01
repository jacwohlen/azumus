import { describe, expect, it, vi } from 'vitest';
import {
  buildMemberInserts,
  groupLabels,
  ID_RETRIES,
  initialInputs,
  insertMembers,
  markSaved,
  preselect,
  reviewMembers,
  summarizeMembers,
  type KnownMember,
  type MemberWrite
} from './members';
import type { MemberEntry, MembersProposal } from './types';

const today = '2027-01-01';

function entry(over: Partial<MemberEntry> = {}): MemberEntry {
  return {
    firstname: 'Lena',
    lastname: 'Müller',
    birthday: '2014-03-04',
    email: '',
    mobile: '',
    licenseNumber: '',
    groups: [],
    confidence: 'high',
    remark: '',
    ...over
  };
}

function proposal(...members: MemberEntry[]): MembersProposal {
  return { members, warnings: [] };
}

const known: KnownMember[] = [
  { id: 1, firstname: 'Tim', lastname: 'Weber', birthday: '2011-07-12', email: null },
  { id: 2, firstname: 'Anna', lastname: 'Keller', birthday: '2010-01-05', archivedAt: '2026-01-01' }
];

function review(p: MembersProposal, inputs = initialInputs(p)) {
  return reviewMembers(p.members, inputs, { known, today });
}

describe('groupLabels', () => {
  it('lowercases and drops the labels the app sets itself', () => {
    expect(groupLabels(['Aktiv', 'Junioren', 'aktiv', 'Probetraining', 'new', ''])).toEqual([
      'aktiv',
      'junioren'
    ]);
  });
});

describe('reviewMembers', () => {
  it('marks new people as new and ticks them', () => {
    const rows = review(proposal(entry()));
    expect(rows[0].status).toBe('new');
    expect(rows[0].selected).toBe(true);
  });

  it('finds a recorded member by name, folded like names', () => {
    const rows = review(proposal(entry({ firstname: 'TIM', lastname: 'Weber', birthday: '' })));
    expect(rows[0].status).toBe('duplicate');
    expect(rows[0].selected).toBe(false);
    expect(rows[0].duplicate).toMatchObject({ kind: 'existing', reason: 'name' });
  });

  it('finds a recorded member by last name and birthday, archived ones too', () => {
    const rows = review(
      proposal(entry({ firstname: 'Anni', lastname: 'Keller', birthday: '2010-01-05' }))
    );
    expect(rows[0].duplicate).toMatchObject({ kind: 'existing', reason: 'birthday' });
  });

  it('finds the same person twice in the list', () => {
    const rows = review(proposal(entry(), entry({ lastname: 'Mueller' })));
    expect(rows[1].duplicate).toEqual({ kind: 'row', index: 0 });
  });

  it('blocks rows with missing or wrong values', () => {
    const rows = review(
      proposal(
        entry({ firstname: '' }),
        entry({ firstname: 'Tom', email: 'tom@' }),
        entry({ firstname: 'Ida', birthday: '2030-01-01' })
      )
    );
    expect(rows.map((r) => r.status)).toEqual(['invalid', 'invalid', 'invalid']);
    expect(rows[0].errors).toEqual([{ code: 'noFirstname' }]);
    expect(rows[1].errors).toEqual([{ code: 'badEmail' }]);
    expect(rows[2].errors).toEqual([{ code: 'futureBirthday' }]);
    expect(summarizeMembers(rows)).toMatchObject({ inserts: 0, blocking: 3 });
  });

  it('warns about a birthday more than 100 years ago', () => {
    const rows = review(proposal(entry({ birthday: '1920-05-01' })));
    expect(rows[0].status).toBe('new');
    expect(rows[0].warnings).toEqual([{ code: 'old' }]);
  });

  it('keeps the first selection while a name is edited', () => {
    const p = proposal(entry());
    let inputs = initialInputs(p);
    inputs = preselect(inputs, review(p, inputs));
    inputs[0] = { ...inputs[0], firstname: 'Tim', lastname: 'Weber' };
    const rows = review(p, inputs);
    expect(rows[0].status).toBe('duplicate');
    expect(rows[0].selected).toBe(true);
  });
});

describe('buildMemberInserts', () => {
  it('writes the form columns, with the groups as labels when asked', () => {
    const p = proposal(
      entry({
        email: 'lena@example.ch',
        mobile: '079 123 45 67',
        licenseNumber: '123456',
        groups: ['Kids']
      }),
      entry({ firstname: 'Tim', lastname: 'Weber' })
    );
    const rows = review(p);
    expect(buildMemberInserts(rows, today, true)).toEqual([
      {
        row: 0,
        values: {
          firstname: 'Lena',
          lastname: 'Müller',
          birthday: '2014-03-04',
          email: 'lena@example.ch',
          mobile: '079 123 45 67',
          license_number: '123456',
          labels: ['new', 'kids']
        }
      }
    ]);
    expect(buildMemberInserts(rows, today, false)[0].values.labels).toEqual(['new']);
  });

  it('never writes a saved row again', () => {
    const p = proposal(entry());
    const inputs = markSaved(initialInputs(p), [0]);
    const rows = review(p, inputs);
    expect(rows[0].status).toBe('saved');
    expect(buildMemberInserts(rows, today, true)).toEqual([]);
  });
});

describe('insertMembers', () => {
  const write = (row: number): MemberWrite => ({
    row,
    values: {
      firstname: 'A',
      lastname: 'B',
      birthday: null,
      email: null,
      mobile: null,
      license_number: null,
      labels: ['new']
    }
  });

  it('tries again when the id is taken, and gives up on other errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const taken = {
      error: { code: '23505', message: 'duplicate key value violates "members_pkey"' }
    };
    const insert = vi
      .fn()
      .mockResolvedValueOnce(taken)
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: { code: '42501', message: 'rls' } });
    const progress: number[] = [];
    const outcome = await insertMembers([write(0), write(1)], insert, (n) => progress.push(n));
    expect(outcome.saved.map((w) => w.row)).toEqual([0]);
    expect(outcome.failed.map((w) => w.row)).toEqual([1]);
    expect(insert).toHaveBeenCalledTimes(3);
    expect(progress).toEqual([1, 2]);
  });

  it('stops after the retries', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const insert = vi.fn().mockResolvedValue({ error: { code: '23505', message: 'members_pkey' } });
    const outcome = await insertMembers([write(0)], insert);
    expect(outcome.failed).toHaveLength(1);
    expect(insert).toHaveBeenCalledTimes(ID_RETRIES + 1);
  });
});
