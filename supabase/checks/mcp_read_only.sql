-- Checks that a token issued to an OAuth client (an AI assistant through
-- the MCP server, docs/MCP.md) only reads
-- (20261222120000_mcp_read_only.sql).
--
-- Runs like api_keys.sql: on a database with every migration and the seed,
-- as postgres, inside one transaction that is rolled back; each scenario
-- sits in a savepoint. A failed check raises and stops:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/mcp_read_only.sql
--
--   A  the app's own sign-in: roles count as before
--   O  an OAuth client's token: no trainer, admin, examiner or TK rights,
--      writes refused, reading as the account may

\set ON_ERROR_STOP 1
\o /dev/null
SET client_min_messages = notice;

BEGIN;

-----------------
-- Helpers (as in api_keys.sql)
-----------------

CREATE FUNCTION pg_temp.ok(p_name text, p_cond boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_cond IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: %', p_name;
  END IF;
  RAISE NOTICE 'ok   %', p_name;
END $$;

-- The SQLSTATE a statement raises, '' when it does not
CREATE FUNCTION pg_temp.state(p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN '';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END $$;

CREATE FUNCTION pg_temp.sign_up(p_id uuid, p_email text, p_status text, p_role text) RETURNS uuid
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  VALUES ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', p_email,
          now(), '{}', '{}', now(), now());
  UPDATE public.user_profiles
     SET status = p_status::public.user_status, role = p_role::public.user_role
   WHERE user_id = p_id;
  RETURN p_id;
END $$;

-- Signed in in the app
CREATE FUNCTION pg_temp.act_as(p_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
END $$;

-- The same account through an OAuth client (Supabase Auth adds client_id)
CREATE FUNCTION pg_temp.act_as_client(p_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated',
                      'client_id', '9a8b7c6d-0000-4000-8000-00000000c1a0')::text, true);
  SET LOCAL ROLE authenticated;
END $$;

-----------------
-- Test data
-----------------

SELECT pg_temp.sign_up('31000000-0000-4000-8000-000000000001', 'mcp.admin@test.ch', 'approved', 'admin');
SELECT pg_temp.sign_up('31000000-0000-4000-8000-000000000002', 'mcp.trainer@test.ch', 'approved', 'trainer');
UPDATE public.user_profiles SET exam_role = 'manager'
 WHERE user_id = '31000000-0000-4000-8000-000000000002';

INSERT INTO public.members (id, firstname, lastname, membership_status)
VALUES (10999001, 'Mia', 'Beispiel', 'active');

-----------------
-- A The app's own sign-in
-----------------

SAVEPOINT s;
DO $$
BEGIN
  PERFORM pg_temp.act_as('31000000-0000-4000-8000-000000000001');
  PERFORM pg_temp.ok('A1 not an OAuth client', NOT public.is_oauth_client());
  PERFORM pg_temp.ok('A2 admin is admin', public.is_admin());
  PERFORM pg_temp.ok('A3 admin writes', public.is_writer());
  PERFORM pg_temp.ok('A4 admin examines', public.is_examiner() AND public.is_exam_manager());
  PERFORM pg_temp.ok('A5 admin adds a training', pg_temp.state(
    $q$INSERT INTO public.trainings (title, weekday, section) VALUES ('MCP-Test', 'Monday', 'Judo')$q$) = '');
  RESET ROLE;

  PERFORM pg_temp.act_as('31000000-0000-4000-8000-000000000002');
  PERFORM pg_temp.ok('A6 trainer writes', public.is_writer());
  PERFORM pg_temp.ok('A7 the TK manages exams', public.is_exam_manager());
  RESET ROLE;
END $$;
ROLLBACK TO SAVEPOINT s;

-----------------
-- O An OAuth client's token
-----------------

SAVEPOINT s;
DO $$
DECLARE
  n integer;
BEGIN
  PERFORM pg_temp.act_as_client('31000000-0000-4000-8000-000000000001');
  PERFORM pg_temp.ok('O1 an OAuth client', public.is_oauth_client());
  PERFORM pg_temp.ok('O2 admin through a client is no admin', NOT public.is_admin());
  PERFORM pg_temp.ok('O3 nor a writer', NOT public.is_writer());
  PERFORM pg_temp.ok('O4 nor examiner or TK', NOT public.is_examiner() AND NOT public.is_exam_manager());
  PERFORM pg_temp.ok('O5 still staff', public.is_staff());
  PERFORM pg_temp.ok('O6 still approved', public.is_approved_user());

  SELECT count(*) INTO n FROM public.members WHERE id = 10999001;
  PERFORM pg_temp.ok('O7 reads members', n = 1);
  SELECT count(*) INTO n FROM public.trainings;
  PERFORM pg_temp.ok('O8 reads trainings', n > 0);

  PERFORM pg_temp.ok('O9 adding a training refused', pg_temp.state(
    $q$INSERT INTO public.trainings (title, weekday, section) VALUES ('MCP-Test', 'Monday', 'Judo')$q$) = '42501');
  UPDATE public.members SET notes = 'changed' WHERE id = 10999001;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM pg_temp.ok('O10 changing a member does nothing', n = 0);
  DELETE FROM public.members WHERE id = 10999001;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM pg_temp.ok('O11 deleting a member does nothing', n = 0);
  PERFORM pg_temp.ok('O12 no admin RPC (API keys)', pg_temp.state(
    $q$SELECT public.api_key_create('MCP', ARRAY['training_plan:read'], '{}', 'full')$q$) <> '');
  RESET ROLE;

  PERFORM pg_temp.act_as_client('31000000-0000-4000-8000-000000000002');
  PERFORM pg_temp.ok('O13 trainer through a client writes nothing', NOT public.is_writer());
  PERFORM pg_temp.ok('O14 TK through a client manages no exams', NOT public.is_exam_manager());
  RESET ROLE;

  SELECT count(*) INTO n FROM public.members WHERE id = 10999001 AND notes IS DISTINCT FROM 'changed';
  PERFORM pg_temp.ok('O15 the member is unchanged', n = 1);
END $$;
ROLLBACK TO SAVEPOINT s;

ROLLBACK;

\o
\echo 'mcp_read_only: all checks passed'
