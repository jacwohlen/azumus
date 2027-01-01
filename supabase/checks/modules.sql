-- Checks that a module a club switched off is closed, not only hidden
-- (20270101150000_modules.sql, docs/SPORTS.md, src/lib/modules.ts).
--
-- Runs like mcp_read_only.sql: on a database with every migration and the
-- seed, as postgres, inside one transaction that is rolled back. A failed
-- check raises and stops:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/modules.sql
--
--   T  every module table has its restrictive policy
--   M  module_enabled() follows app_settings modules.off
--   R  a signed-in account neither reads nor writes a module that is off
--   A  the API key, the calendar feed and the Daten-Assistent refuse it

\set ON_ERROR_STOP 1
\o /dev/null
SET client_min_messages = notice;

BEGIN;

CREATE FUNCTION pg_temp.ok(p_name text, p_cond boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_cond IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: %', p_name;
  END IF;
  RAISE NOTICE 'ok   %', p_name;
END $$;

CREATE FUNCTION pg_temp.state(p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN '';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END $$;

CREATE FUNCTION pg_temp.sign_up(p_id uuid, p_email text, p_role text) RETURNS uuid
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  VALUES ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', p_email,
          now(), '{}', '{}', now(), now());
  UPDATE public.user_profiles
     SET status = 'approved'::public.user_status, role = p_role::public.user_role
   WHERE user_id = p_id;
  RETURN p_id;
END $$;

CREATE FUNCTION pg_temp.act_as(p_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;

CREATE FUNCTION pg_temp.switch_off(p_modules text[]) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.app_settings (key, value) VALUES ('modules.off', to_jsonb(p_modules))
  ON CONFLICT (key) DO UPDATE SET value = excluded.value;
$$;

SELECT pg_temp.sign_up('32000000-0000-4000-8000-000000000001', 'modules.admin@test.ch', 'admin');
SELECT pg_temp.sign_up('32000000-0000-4000-8000-000000000002', 'modules.trainer@test.ch', 'trainer');

INSERT INTO public.members (id, firstname, lastname, membership_status)
VALUES (10999101, 'Nora', 'Beispiel', 'active');
INSERT INTO public.exams (section, title, date) VALUES ('Judo', 'Modul-Test', '2027-03-01');
DELETE FROM public.app_settings WHERE key = 'modules.off';

-----------------
-- T Tables
-----------------

DO $$
DECLARE
  v_missing text;
BEGIN
  -- Every table of a module: the ones the migration names, and any later
  -- exam_* / training_plan_* table (a new module table needs its policy)
  SELECT string_agg(t.tablename, ', ' ORDER BY t.tablename) INTO v_missing
  FROM pg_tables t
  WHERE t.schemaname = 'public'
    AND (t.tablename IN ('member_grades', 'member_medals', 'exams', 'ai_imports')
         OR t.tablename LIKE 'exam\_%' OR t.tablename LIKE 'training\_plan\_%')
    AND NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = t.tablename
        AND p.permissive = 'RESTRICTIVE'
        AND p.qual LIKE '%module_enabled%' AND p.with_check LIKE '%module_enabled%'
    );
  PERFORM pg_temp.ok('T1 every module table has a restrictive module policy (missing: '
    || coalesce(v_missing, 'none') || ')', v_missing IS NULL);
END $$;

-----------------
-- M module_enabled()
-----------------

SAVEPOINT s;
DO $$
BEGIN
  PERFORM pg_temp.ok('M1 no row: every module on',
    public.module_enabled('grades') AND public.module_enabled('exams')
    AND public.module_enabled('trainingPlan') AND public.module_enabled('assistant'));
  PERFORM pg_temp.switch_off(ARRAY['exams']);
  PERFORM pg_temp.ok('M2 exams off, grades on',
    NOT public.module_enabled('exams') AND public.module_enabled('grades'));
  PERFORM pg_temp.switch_off(ARRAY['grades']);
  PERFORM pg_temp.ok('M3 grades off takes the exams along',
    NOT public.module_enabled('grades') AND NOT public.module_enabled('exams'));
  UPDATE public.app_settings SET value = '"exams"' WHERE key = 'modules.off';
  PERFORM pg_temp.ok('M4 a value that is no list switches nothing off', public.module_enabled('exams'));
END $$;
ROLLBACK TO SAVEPOINT s;

-----------------
-- R Reading and writing
-----------------

SAVEPOINT s;
DO $$
DECLARE
  n integer;
BEGIN
  PERFORM pg_temp.act_as('32000000-0000-4000-8000-000000000002');
  SELECT count(*) INTO n FROM public.exams WHERE title = 'Modul-Test';
  PERFORM pg_temp.ok('R1 module on: the trainer reads the exam day', n = 1);
  PERFORM pg_temp.ok('R2 module on: the trainer records a grade', pg_temp.state(
    $q$INSERT INTO public.member_grades ("memberId", section, grade, "examDate")
       VALUES (10999101, 'Judo', '6. Kyu', '2026-06-01')$q$) = '');
  RESET ROLE;

  PERFORM pg_temp.switch_off(ARRAY['grades']);
  PERFORM pg_temp.act_as('32000000-0000-4000-8000-000000000002');
  SELECT count(*) INTO n FROM public.exams WHERE title = 'Modul-Test';
  PERFORM pg_temp.ok('R3 grades off: no exam day (exams need grades)', n = 0);
  SELECT count(*) INTO n FROM public.member_grades WHERE "memberId" = 10999101;
  PERFORM pg_temp.ok('R4 grades off: the grade is not read', n = 0);
  PERFORM pg_temp.ok('R5 grades off: no grade recorded', pg_temp.state(
    $q$INSERT INTO public.member_grades ("memberId", section, grade, "examDate")
       VALUES (10999101, 'Judo', '5. Kyu', '2026-09-01')$q$) = '42501');
  RESET ROLE;

  SELECT count(*) INTO n FROM public.member_grades WHERE "memberId" = 10999101;
  PERFORM pg_temp.ok('R6 the data stays', n = 1);

  DELETE FROM public.app_settings WHERE key = 'modules.off';
  PERFORM pg_temp.act_as('32000000-0000-4000-8000-000000000002');
  SELECT count(*) INTO n FROM public.member_grades WHERE "memberId" = 10999101;
  PERFORM pg_temp.ok('R7 switched on again: the grade is back', n = 1);
  RESET ROLE;

  PERFORM pg_temp.switch_off(ARRAY['trainingPlan']);
  PERFORM pg_temp.act_as('32000000-0000-4000-8000-000000000001');
  SELECT count(*) INTO n FROM public.training_plan_trainings;
  PERFORM pg_temp.ok('R8 training plan off: the admin reads no planned training', n = 0);
  PERFORM pg_temp.ok('R9 the core stays: the trainings are read',
    (SELECT count(*) FROM public.trainings) > 0);
  RESET ROLE;
END $$;
ROLLBACK TO SAVEPOINT s;

-----------------
-- A API key, calendar feed, Daten-Assistent
-----------------

SAVEPOINT s;
DO $$
DECLARE
  k text;
  v_token text;
BEGIN
  PERFORM pg_temp.act_as('32000000-0000-4000-8000-000000000001');
  k := public.api_key_create('Modul-Test', ARRAY['training_plan:read'], '{}', 'full')->>'key';
  v_token := public.calendar_feed_token(false);
  RESET ROLE;

  PERFORM pg_temp.ok('A1 training plan on: the key works',
    (public.api_key_use(k, 'training_plan:read')).id IS NOT NULL);
  PERFORM pg_temp.ok('A2 training plan on: the feed answers', public.calendar_feed(v_token) IS NOT NULL);

  PERFORM pg_temp.switch_off(ARRAY['trainingPlan']);
  PERFORM pg_temp.ok('A3 training plan off: the key answers like an unknown one',
    (public.api_key_use(k, 'training_plan:read')).id IS NULL);
  PERFORM pg_temp.ok('A4 training plan off: no feed', public.calendar_feed(v_token) IS NULL);

  PERFORM pg_temp.act_as('32000000-0000-4000-8000-000000000002');
  PERFORM pg_temp.ok('A5 training plan off: no training plan import',
    pg_temp.state($q$SELECT public.ai_import_begin('training_plan')$q$) = '42501');
  PERFORM pg_temp.ok('A6 an attendance import still starts',
    pg_temp.state($q$SELECT public.ai_import_begin('attendance')$q$) = '');
  RESET ROLE;

  PERFORM pg_temp.switch_off(ARRAY['assistant']);
  PERFORM pg_temp.act_as('32000000-0000-4000-8000-000000000002');
  PERFORM pg_temp.ok('A7 assistant off: no import at all',
    pg_temp.state($q$SELECT public.ai_import_begin('attendance')$q$) = '42501');
  RESET ROLE;
END $$;
ROLLBACK TO SAVEPOINT s;

ROLLBACK;

\o
\echo 'modules: all checks passed'
