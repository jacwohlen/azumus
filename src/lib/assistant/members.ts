import { isValidEmail } from '#lib/emailAddress.ts';
import { normalizeName } from './nameMatch';
import { cleanEmail, cleanPhone, cleanText, isIsoDate, MAX_LENGTH } from './proposals';
import type { MemberEntry, MembersProposal } from './types';

/**
 * Review of a member list read by the Daten-Assistent (kind 'members'):
 * one editable row per person, checked against the members already
 * recorded (same first and last name, or same last name and birthday),
 * and turned into the rows the "Mitglied erfassen" form would insert.
 * Existing members are never changed. Pure, so MembersReview only renders
 * and saves what comes out of here.
 */

/** An insert that hits a taken id is tried again this often (see insertMembers) */
export const ID_RETRIES = 10;

/** Oldest plausible age; an older birthday is only a warning (often a misread year) */
export const MAX_AGE = 100;

/**
 * Labels the app sets itself and that would change a member's status
 * (`probetraining` makes a trial candidate): never taken from a list.
 */
const RESERVED_LABELS = new Set(['new', 'probetraining']);

/** The groups of a list as labels: lowercase like the member form's, reserved ones left out. */
export function groupLabels(groups: readonly string[]): string[] {
  const labels = groups
    .map((g) => cleanText(g, MAX_LENGTH.short).toLowerCase())
    .filter((l) => l && !RESERVED_LABELS.has(l));
  return [...new Set(labels)];
}

/** A member already recorded, as the review loads it. */
export interface KnownMember {
  id: number | string;
  firstname: string;
  lastname: string;
  birthday?: string | null;
  email?: string | null;
  archivedAt?: string | null;
}

/** What the user can change per row. */
export interface MemberRowInput {
  firstname: string;
  lastname: string;
  /** YYYY-MM-DD, '' while missing */
  birthday: string;
  email: string;
  mobile: string;
  licenseNumber: string;
  /**
   * Ticked or unticked; null: every row but a duplicate is created.
   * MembersReview fixes it once with `preselect`, so only the user's own
   * click changes it later.
   */
  include: boolean | null;
  /** Created by an earlier apply of this review: never written again */
  saved: boolean;
}

export type MemberRowStatus = 'new' | 'duplicate' | 'invalid' | 'saved';

export type MemberIssue =
  | { code: 'noFirstname' }
  | { code: 'noLastname' }
  | { code: 'badBirthday' }
  | { code: 'futureBirthday' }
  | { code: 'badEmail' }
  /** More than MAX_AGE years ago: often a misread year */
  | { code: 'old' };

/** The member a row seems to repeat. */
export type MemberDuplicate =
  | { kind: 'existing'; member: KnownMember; reason: 'name' | 'birthday' }
  /** An earlier row of the same list */
  | { kind: 'row'; index: number };

export interface MemberReviewRow {
  entry: MemberEntry;
  input: MemberRowInput;
  status: MemberRowStatus;
  /** Created on apply */
  selected: boolean;
  duplicate: MemberDuplicate | null;
  /** Missing or wrong values; such a row is never written (none for a saved row) */
  errors: MemberIssue[];
  /** Worth a second look, no reason not to save */
  warnings: MemberIssue[];
  /** Ticked but not valid yet: apply waits for a fix or an untick */
  blocking: boolean;
}

export interface MemberReviewContext {
  known: readonly KnownMember[];
  /** YYYY-MM-DD, local date */
  today: string;
}

export function initialInputs(proposal: MembersProposal): MemberRowInput[] {
  return proposal.members.map((entry) => ({
    firstname: entry.firstname,
    lastname: entry.lastname,
    birthday: isIsoDate(entry.birthday) ? entry.birthday : '',
    email: entry.email,
    mobile: entry.mobile,
    licenseNumber: entry.licenseNumber,
    include: null,
    saved: false
  }));
}

/** Folded full name ("Müller Lena" and "Mueller Lena" are one), '' without both parts */
function nameKey(firstname: string, lastname: string): string {
  const first = normalizeName(firstname);
  const last = normalizeName(lastname);
  return first && last ? `${last}|${first}` : '';
}

function inputErrors(input: MemberRowInput, today: string): MemberIssue[] {
  const errors: MemberIssue[] = [];
  if (!cleanText(input.firstname, MAX_LENGTH.name)) errors.push({ code: 'noFirstname' });
  if (!cleanText(input.lastname, MAX_LENGTH.name)) errors.push({ code: 'noLastname' });
  if (input.birthday) {
    if (!isIsoDate(input.birthday)) errors.push({ code: 'badBirthday' });
    else if (input.birthday > today) errors.push({ code: 'futureBirthday' });
  }
  const email = cleanEmail(input.email);
  if (email && !isValidEmail(email)) errors.push({ code: 'badEmail' });
  return errors;
}

function yearsBefore(today: string, years: number): string {
  return `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
}

/**
 * The recorded member a row repeats: the same first and last name (folded
 * like names are matched), else the same last name and birthday (a
 * nickname or a misread first name). Archived members count too.
 */
function findKnown(
  input: MemberRowInput,
  byName: Map<string, KnownMember>,
  byLastBirthday: Map<string, KnownMember>
): MemberDuplicate | null {
  const key = nameKey(input.firstname, input.lastname);
  const byKey = key ? byName.get(key) : undefined;
  if (byKey) return { kind: 'existing', member: byKey, reason: 'name' };
  const last = normalizeName(input.lastname);
  if (last && isIsoDate(input.birthday)) {
    const other = byLastBirthday.get(`${last}|${input.birthday}`);
    if (other) return { kind: 'existing', member: other, reason: 'birthday' };
  }
  return null;
}

/**
 * One review row per person read. Status: 'saved' once an earlier apply of
 * this review created it, 'duplicate' when a recorded member or an earlier
 * row is the same person (not created unless the user ticks it), 'invalid'
 * while a required value is missing or wrong, else 'new'.
 */
export function reviewMembers(
  entries: MemberEntry[],
  inputs: MemberRowInput[],
  ctx: MemberReviewContext
): MemberReviewRow[] {
  const byName = new Map<string, KnownMember>();
  const byLastBirthday = new Map<string, KnownMember>();
  for (const member of ctx.known) {
    const key = nameKey(member.firstname, member.lastname);
    if (key && !byName.has(key)) byName.set(key, member);
    const last = normalizeName(member.lastname);
    if (last && member.birthday && isIsoDate(member.birthday)) {
      const k = `${last}|${member.birthday}`;
      if (!byLastBirthday.has(k)) byLastBirthday.set(k, member);
    }
  }
  const oldest = yearsBefore(ctx.today, MAX_AGE);

  return entries.map((entry, i): MemberReviewRow => {
    const input = inputs[i];
    if (input.saved) {
      return {
        entry,
        input,
        status: 'saved',
        selected: false,
        duplicate: null,
        errors: [],
        warnings: [],
        blocking: false
      };
    }
    const errors = inputErrors(input, ctx.today);
    let duplicate = findKnown(input, byName, byLastBirthday);
    if (!duplicate) {
      const key = nameKey(input.firstname, input.lastname);
      const index = key
        ? inputs.slice(0, i).findIndex((o) => nameKey(o.firstname, o.lastname) === key)
        : -1;
      if (index >= 0) duplicate = { kind: 'row', index };
    }
    const warnings: MemberIssue[] = [];
    if (isIsoDate(input.birthday) && input.birthday < oldest) warnings.push({ code: 'old' });

    const status: MemberRowStatus = duplicate ? 'duplicate' : errors.length > 0 ? 'invalid' : 'new';
    const selected = input.include ?? status !== 'duplicate';
    return {
      entry,
      input,
      status,
      selected,
      duplicate,
      errors,
      warnings,
      blocking: selected && errors.length > 0
    };
  });
}

/**
 * Fixes the default selection once (duplicates unticked, everything else
 * ticked), so editing a name never unticks a row by itself.
 */
export function preselect(inputs: MemberRowInput[], rows: MemberReviewRow[]): MemberRowInput[] {
  return inputs.map((input, i) => ({ ...input, include: input.include ?? rows[i].selected }));
}

export interface MemberReviewSummary {
  inserts: number;
  blocking: number;
  byStatus: Record<MemberRowStatus, number>;
}

export function summarizeMembers(rows: MemberReviewRow[]): MemberReviewSummary {
  const byStatus: Record<MemberRowStatus, number> = { new: 0, duplicate: 0, invalid: 0, saved: 0 };
  for (const row of rows) byStatus[row.status]++;
  return {
    inserts: rows.filter((r) => r.selected && r.errors.length === 0).length,
    blocking: rows.filter((r) => r.blocking).length,
    byStatus
  };
}

// ----- What is written -----

/** The columns of the "Mitglied erfassen" form (dashboard/members) the assistant fills. */
export interface MemberInsert {
  firstname: string;
  lastname: string;
  birthday: string | null;
  email: string | null;
  mobile: string | null;
  license_number: string | null;
  labels: string[];
}

export interface MemberWrite {
  /** Index of the review row */
  row: number;
  values: MemberInsert;
}

/**
 * The members to create, checked once more: only ticked rows without
 * errors that were not saved before. `withGroups` adds the list's groups
 * as labels next to 'new', as the member form marks a member created in
 * the app.
 */
export function buildMemberInserts(
  rows: MemberReviewRow[],
  today: string,
  withGroups: boolean
): MemberWrite[] {
  const writes: MemberWrite[] = [];
  rows.forEach((row, index) => {
    const { input } = row;
    if (!row.selected || row.errors.length > 0 || input.saved) return;
    if (inputErrors(input, today).length > 0) return;
    writes.push({
      row: index,
      values: {
        firstname: cleanText(input.firstname, MAX_LENGTH.name),
        lastname: cleanText(input.lastname, MAX_LENGTH.name),
        birthday: input.birthday || null,
        email: cleanEmail(input.email) || null,
        mobile: cleanPhone(input.mobile) || null,
        license_number: cleanText(input.licenseNumber, MAX_LENGTH.short) || null,
        labels: ['new', ...(withGroups ? groupLabels(row.entry.groups) : [])]
      }
    });
  });
  return writes;
}

// ----- Saving -----

export type InsertResult = PromiseLike<{
  error: { code?: string; message?: string } | null;
}>;

export interface InsertOutcome {
  saved: MemberWrite[];
  failed: MemberWrite[];
}

/** The id the identity column handed out is taken (the Webling sync writes its own ids) */
function isTakenId(error: { code?: string; message?: string }): boolean {
  return error.code === '23505' && (error.message ?? '').includes('members_pkey');
}

/**
 * Creates the members one by one, so each succeeds or fails on its own and
 * the progress can be shown. A taken id (23505 on members_pkey) wrote
 * nothing and is tried again with the next one; any other error ends the row.
 */
export async function insertMembers(
  writes: MemberWrite[],
  insert: (values: MemberInsert) => InsertResult,
  onProgress?: (done: number) => void
): Promise<InsertOutcome> {
  const outcome: InsertOutcome = { saved: [], failed: [] };
  for (const write of writes) {
    let ok = false;
    try {
      for (let attempt = 0; attempt <= ID_RETRIES; attempt++) {
        const { error } = await insert(write.values);
        if (!error) {
          ok = true;
          break;
        }
        if (!isTakenId(error)) {
          console.error('Error creating a member from the assistant:', error.code);
          break;
        }
      }
    } catch (err) {
      console.error('Error creating a member from the assistant:', err);
    }
    (ok ? outcome.saved : outcome.failed).push(write);
    onProgress?.(outcome.saved.length + outcome.failed.length);
  }
  return outcome;
}

/** The rows an apply created: shown as saved, never written again. */
export function markSaved(inputs: MemberRowInput[], rows: readonly number[]): MemberRowInput[] {
  return inputs.map((input, i) => (rows.includes(i) ? { ...input, saved: true } : input));
}
