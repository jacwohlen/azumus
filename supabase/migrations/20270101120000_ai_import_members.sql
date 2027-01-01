-- Daten-Assistent: a new kind 'members' reads a member list (Mitgliederliste:
-- spreadsheet export, CSV, photo) into new member records, e.g. while a new
-- club sets up Azumus (docs/ONBOARDING.md, docs/AI_ASSISTANT.md). Saved by the
-- browser into members under RLS (members_insert: is_writer()), so the role
-- check is the same as for the other kinds except the training plan.
--
-- The previous release never sends 'members', so it keeps working while this
-- migration is applied ahead of it (club instances).

ALTER TABLE public.ai_imports DROP CONSTRAINT IF EXISTS ai_imports_kind_check;
ALTER TABLE public.ai_imports ADD CONSTRAINT ai_imports_kind_check
  CHECK (kind IN ('grades', 'attendance', 'training_plan', 'lesson_plan', 'events', 'members'));

CREATE OR REPLACE FUNCTION public.ai_import_begin(p_kind text)
RETURNS TABLE (id bigint, remaining integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_limits record;
  v_mine integer;
  v_club integer;
  v_id bigint;
BEGIN
  IF p_kind IS NULL
     OR p_kind NOT IN ('grades', 'attendance', 'training_plan', 'lesson_plan', 'events', 'members') THEN
    RAISE EXCEPTION 'invalid kind' USING ERRCODE = '22023';
  END IF;
  -- The same predicates as the RLS of the tables the proposal is saved to
  IF v_uid IS NULL
     OR (p_kind = 'training_plan' AND NOT public.is_exam_manager())
     OR (p_kind <> 'training_plan' AND NOT public.is_writer()) THEN
    RAISE EXCEPTION 'NOT_ALLOWED' USING ERRCODE = '42501';
  END IF;

  -- Serialize so concurrent requests cannot all pass the limits at once.
  -- Held until the transaction ends.
  PERFORM pg_advisory_xact_lock(hashtext('public.ai_import_begin'));

  SELECT * INTO v_limits FROM public.ai_import_limits();

  SELECT count(*) INTO v_mine FROM public.ai_imports a
    WHERE a.user_id = v_uid AND a.created_at > now() - interval '24 hours';
  SELECT count(*) INTO v_club FROM public.ai_imports a
    WHERE a.created_at > now() - interval '24 hours';
  IF v_mine >= v_limits.per_user OR v_club >= v_limits.per_club THEN
    RAISE EXCEPTION 'too many extractions, try again tomorrow' USING ERRCODE = 'PT429';
  END IF;

  INSERT INTO public.ai_imports (user_id, kind) VALUES (v_uid, p_kind)
    RETURNING ai_imports.id INTO v_id;

  RETURN QUERY SELECT v_id,
    greatest(0, least(v_limits.per_user - v_mine - 1, v_limits.per_club - v_club - 1));
END;
$$;

-- Grants are kept by CREATE OR REPLACE (authenticated, service_role; not anon).
