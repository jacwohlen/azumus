import type { PageLoad } from './$types';
import { error as err } from '@sveltejs/kit';
import { supabaseClient } from '#lib/supabase.ts';
import { fetchAllRows } from '#lib/assistant/attendance.ts';
import {
  buildAttendanceOverview,
  parseAttendanceYear,
  yearRange,
  type AttendanceLog,
  type AttendancePerson
} from '#lib/trainingAttendance.ts';

/** Ids per .in() filter, so the request URL stays short */
const ID_CHUNK = 200;

export const load: PageLoad = async ({ params, parent, url }) => {
  const year = parseAttendanceYear(url.searchParams.get('year'), new Date());
  const range = yearRange(year);

  // The check-ins depend only on the route, so they start alongside the
  // layout's training row instead of waiting for it
  const logsPromise = fetchAllRows<AttendanceLog>((a, b) => {
    let q = supabaseClient
      .from('logs')
      .select('date, memberId, trainerRole')
      .eq('trainingId', params.trainingId)
      .not('memberId', 'is', null);
    if (range) q = q.gte('date', range.from).lte('date', range.to);
    return q.order('date').order('memberId').range(a, b).returns<AttendanceLog[]>();
  });

  const [{ participants }, logs] = await Promise.all([parent(), logsPromise]).catch((e) => {
    throw err(500, e instanceof Error ? e.message : String(e));
  });

  // The layout selects `participants (memberId, trialStartDate)`
  const listIds = ((participants ?? []) as unknown as { memberId: number }[]).map((p) =>
    Number(p.memberId)
  );
  const ids = [...new Set([...listIds, ...logs.map((l) => l.memberId)])];
  const people: AttendancePerson[] = [];
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(ids.length / ID_CHUNK) }, (_, i) =>
      supabaseClient
        .from('members')
        .select('id, firstname, lastname')
        .in('id', ids.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK))
        .returns<AttendancePerson[]>()
    )
  );
  for (const { data, error } of pages) {
    if (error) throw err(500, error.message);
    people.push(...(data ?? []));
  }

  return {
    year,
    overview: buildAttendanceOverview(logs, people, listIds)
  };
};
