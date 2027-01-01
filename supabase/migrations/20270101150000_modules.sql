-- Modules a club switches on or off (docs/SPORTS.md, src/lib/modules.ts).
--
-- A module is off while its id is in the app_settings row 'modules.off'
-- (a jsonb array; no row: everything on, so nothing changes for a club
-- that never used the switch). The Q-Prüfungen need the grades.
--
-- Off means closed, not only hidden in the menu:
--   * a restrictive RLS policy on every table of the module: signed-in
--     accounts (the app, MCP) neither read nor write them; the rows stay and
--     come back when the module is switched on again
--   * api_key_use(): a key's training_plan:read answers like an unknown key
--   * calendar_feed(): no feed while the training plan is off
--   * ai_imports: the Daten-Assistent starts no import (ai_import_begin()
--     inserts the row, and a trigger refuses it), nor one of a kind whose
--     module is off (grades, training plan)
-- The module's other SECURITY DEFINER functions are only called from its
-- pages, which the app no longer shows.

CREATE OR REPLACE FUNCTION public.module_enabled(p_module text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.app_settings s
    WHERE s.key = 'modules.off'
      AND jsonb_typeof(s.value) = 'array'
      AND (s.value ? p_module OR (p_module = 'exams' AND s.value ? 'grades'))
  );
$$;
COMMENT ON FUNCTION public.module_enabled(text) IS
  'False while the club switched the module off (app_settings modules.off); exams need grades';
REVOKE EXECUTE ON FUNCTION public.module_enabled(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.module_enabled(text) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Module tables
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS member_grades_module ON public.member_grades;
CREATE POLICY member_grades_module ON public.member_grades AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('grades')))
  WITH CHECK ((SELECT public.module_enabled('grades')));
DROP POLICY IF EXISTS member_medals_module ON public.member_medals;
CREATE POLICY member_medals_module ON public.member_medals AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('medals')))
  WITH CHECK ((SELECT public.module_enabled('medals')));
DROP POLICY IF EXISTS exams_module ON public.exams;
CREATE POLICY exams_module ON public.exams AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('exams')))
  WITH CHECK ((SELECT public.module_enabled('exams')));
DROP POLICY IF EXISTS exam_candidates_module ON public.exam_candidates;
CREATE POLICY exam_candidates_module ON public.exam_candidates AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('exams')))
  WITH CHECK ((SELECT public.module_enabled('exams')));
DROP POLICY IF EXISTS exam_examiners_module ON public.exam_examiners;
CREATE POLICY exam_examiners_module ON public.exam_examiners AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('exams')))
  WITH CHECK ((SELECT public.module_enabled('exams')));
DROP POLICY IF EXISTS exam_programs_module ON public.exam_programs;
CREATE POLICY exam_programs_module ON public.exam_programs AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('exams')))
  WITH CHECK ((SELECT public.module_enabled('exams')));
DROP POLICY IF EXISTS exam_scores_module ON public.exam_scores;
CREATE POLICY exam_scores_module ON public.exam_scores AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('exams')))
  WITH CHECK ((SELECT public.module_enabled('exams')));
DROP POLICY IF EXISTS training_plan_trainings_module ON public.training_plan_trainings;
CREATE POLICY training_plan_trainings_module ON public.training_plan_trainings AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('trainingPlan')))
  WITH CHECK ((SELECT public.module_enabled('trainingPlan')));
DROP POLICY IF EXISTS training_plan_sessions_module ON public.training_plan_sessions;
CREATE POLICY training_plan_sessions_module ON public.training_plan_sessions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('trainingPlan')))
  WITH CHECK ((SELECT public.module_enabled('trainingPlan')));
DROP POLICY IF EXISTS training_plan_breaks_module ON public.training_plan_breaks;
CREATE POLICY training_plan_breaks_module ON public.training_plan_breaks AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('trainingPlan')))
  WITH CHECK ((SELECT public.module_enabled('trainingPlan')));
DROP POLICY IF EXISTS training_plan_requests_module ON public.training_plan_requests;
CREATE POLICY training_plan_requests_module ON public.training_plan_requests AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('trainingPlan')))
  WITH CHECK ((SELECT public.module_enabled('trainingPlan')));
DROP POLICY IF EXISTS training_plan_told_module ON public.training_plan_told;
CREATE POLICY training_plan_told_module ON public.training_plan_told AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('trainingPlan')))
  WITH CHECK ((SELECT public.module_enabled('trainingPlan')));
DROP POLICY IF EXISTS training_plan_told_trainings_module ON public.training_plan_told_trainings;
CREATE POLICY training_plan_told_trainings_module ON public.training_plan_told_trainings AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('trainingPlan')))
  WITH CHECK ((SELECT public.module_enabled('trainingPlan')));
DROP POLICY IF EXISTS training_plan_mails_module ON public.training_plan_mails;
CREATE POLICY training_plan_mails_module ON public.training_plan_mails AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('trainingPlan')))
  WITH CHECK ((SELECT public.module_enabled('trainingPlan')));
DROP POLICY IF EXISTS training_plan_mail_optouts_module ON public.training_plan_mail_optouts;
CREATE POLICY training_plan_mail_optouts_module ON public.training_plan_mail_optouts AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('trainingPlan')))
  WITH CHECK ((SELECT public.module_enabled('trainingPlan')));
DROP POLICY IF EXISTS ai_imports_module ON public.ai_imports;
CREATE POLICY ai_imports_module ON public.ai_imports AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.module_enabled('assistant')))
  WITH CHECK ((SELECT public.module_enabled('assistant')));

-- ---------------------------------------------------------------------------
-- Daten-Assistent
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ai_imports_guard_module()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT public.module_enabled('assistant')
     OR (NEW.kind = 'grades' AND NOT public.module_enabled('grades'))
     OR (NEW.kind = 'training_plan' AND NOT public.module_enabled('trainingPlan')) THEN
    RAISE EXCEPTION 'MODULE_OFF' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.ai_imports_guard_module() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ai_imports_guard_module ON public.ai_imports;
CREATE TRIGGER ai_imports_guard_module
  BEFORE INSERT ON public.ai_imports
  FOR EACH ROW EXECUTE FUNCTION public.ai_imports_guard_module();

-- ---------------------------------------------------------------------------
-- API keys: as in 20261110120000_api_keys.sql, plus the module check
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_key_use(p_key text, p_scope text)
RETURNS public.api_keys
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key public.api_keys;
BEGIN
  IF p_key IS NULL OR p_key !~ '^alleda_[0-9a-f]{48}$' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_key FROM public.api_keys
  WHERE key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex')
    AND p_scope = ANY (scopes);
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  -- A scope whose module the club switched off answers like an unknown key
  IF p_scope = 'training_plan:read' AND NOT public.module_enabled('trainingPlan') THEN
    RETURN NULL;
  END IF;

  IF v_key.last_used_at IS NULL OR v_key.last_used_at < now() - interval '1 minute' THEN
    UPDATE public.api_keys SET last_used_at = now() WHERE id = v_key.id;
  END IF;
  RETURN v_key;
END;
$$;

-- ---------------------------------------------------------------------------
-- Calendar feeds: as in 20261106120000_calendar_feeds.sql, plus the module check
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calendar_feed(p_token text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    -- The account's members for "Meine Trainings": mirrors my_member_ids()
    -- for staff (20261027120000_member_access_requires_membership.sql), the
    -- linked member and the non-trial members with the account's address;
    -- the membership rule there only applies to member accounts
    'member_ids', COALESCE((
      SELECT jsonb_agg(x.id ORDER BY x.id)
      FROM (
        SELECT m.id FROM public.members m
        WHERE m.id = p.member_id
        UNION
        SELECT m.id FROM public.members m
        WHERE m.email IS NOT NULL
          AND public.normalize_email(m.email) = public.normalize_email(p.email)
          AND NOT public.has_trial_label(m.labels)
      ) x
    ), '[]'::jsonb),
    'trainings', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id,
        'title', t.title,
        'weekday', t.weekday,
        'dateFrom', t."dateFrom",
        'dateTo', t."dateTo",
        'section', t.section,
        'mainTrainerId', t."mainTrainerId"
      ) ORDER BY t.id)
      FROM public.trainings t
      JOIN public.training_plan_trainings pt ON pt.training_id = t.id
    ), '[]'::jsonb),
    'sessions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', s.id,
        'training_id', s.training_id,
        'date', s.date,
        'trainer_id', s.trainer_id,
        'topic', s.topic,
        'notes', s.notes,
        'cancelled', s.cancelled,
        'updated_at', s.updated_at
      ) ORDER BY s.date, s.training_id)
      FROM public.training_plan_sessions s
      JOIN public.training_plan_trainings pt ON pt.training_id = s.training_id
      WHERE s.date BETWEEN w.date_from AND w.date_to
    ), '[]'::jsonb),
    'breaks', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', b.id,
        'title', b.title,
        'date_from', b.date_from,
        'date_to', b.date_to,
        'cancels_training', b.cancels_training
      ) ORDER BY b.date_from, b.id)
      FROM public.training_plan_breaks b
      WHERE b.date_to >= w.date_from AND b.date_from <= w.date_to
    ), '[]'::jsonb),
    -- Names of the planned trainers and the main trainers, nothing else
    'trainers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', m.id,
        'firstname', m.firstname,
        'lastname', m.lastname
      ) ORDER BY m.id)
      FROM public.members m
      WHERE m.id IN (
        SELECT s.trainer_id
        FROM public.training_plan_sessions s
        JOIN public.training_plan_trainings pt ON pt.training_id = s.training_id
        WHERE s.date BETWEEN w.date_from AND w.date_to
        UNION
        SELECT t."mainTrainerId"
        FROM public.trainings t
        JOIN public.training_plan_trainings pt ON pt.training_id = t.id
      )
    ), '[]'::jsonb)
  )
  FROM public.calendar_feeds f
  JOIN public.user_profiles p ON p.user_id = f.user_id
  CROSS JOIN (
    -- Dates are 'YYYY-MM-DD' text like everywhere in the plan
    SELECT to_char(current_date - 70, 'YYYY-MM-DD') AS date_from,
           to_char(current_date + 400, 'YYYY-MM-DD') AS date_to
  ) w
  WHERE p_token IS NOT NULL
    AND f.token = p_token
    AND p.status = 'approved'
    AND p.role IN ('viewer', 'trainer', 'admin')
    AND public.module_enabled('trainingPlan');
$$;
