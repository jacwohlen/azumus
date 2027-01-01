-- Grade ladders without sport knowledge in the app.
--
-- Until now the app read two things out of a grade's *name*: how grades of
-- different sections compare ("2. Kyu" below "1. Dan", half belts such as
-- "5.5 Kyu") and how many stripes a black belt shows ("3. Dan"). Both only
-- work for kyu/dan ladders. They become data of the ladder:
--
--   level    comparable height of a grade across sections (higher = more
--            advanced); null falls back to "gradeRank" in the app
--   stripes  marks drawn on the grade's belt or badge (0 = none)
--
-- Existing rows are filled once with exactly what the app computed before,
-- so nothing changes on screen. New ladders set the values themselves.
-- "isDan" keeps its meaning: a master grade (no kyu registration, the
-- black belt badge).

ALTER TABLE public.grade_definitions
  ADD COLUMN IF NOT EXISTS level numeric,
  ADD COLUMN IF NOT EXISTS stripes smallint NOT NULL DEFAULT 0;

ALTER TABLE public.grade_definitions
  DROP CONSTRAINT IF EXISTS grade_definitions_stripes_check;
ALTER TABLE public.grade_definitions
  ADD CONSTRAINT grade_definitions_stripes_check CHECK (stripes BETWEEN 0 AND 10);

COMMENT ON COLUMN public.grade_definitions.level IS
  'Height of the grade comparable across sections (higher = more advanced); null = use gradeRank';
COMMENT ON COLUMN public.grade_definitions.stripes IS
  'Marks drawn on the grade''s belt or badge, e.g. one per dan on a black belt';

-- The former name parsing (src/lib/gradeUtils.ts before this migration):
-- the number the name starts with; a master grade is 100 + n, any other 10 - n;
-- no number: the rank. Stripes: "n. Dan" with n from 1 to 6 on a master grade.
UPDATE public.grade_definitions
SET level = CASE
      WHEN substring(grade FROM '^\s*(\d+(?:\.\d+)?)') IS NULL THEN "gradeRank"
      WHEN "isDan" THEN 100 + substring(grade FROM '^\s*(\d+(?:\.\d+)?)')::numeric
      ELSE 10 - substring(grade FROM '^\s*(\d+(?:\.\d+)?)')::numeric
    END
WHERE level IS NULL;

UPDATE public.grade_definitions
SET stripes = substring(grade FROM '(?i)(\d+)\.?\s*dan\M')::int
WHERE "isDan"
  AND stripes = 0
  AND substring(grade FROM '(?i)(\d+)\.?\s*dan\M')::int BETWEEN 1 AND 6;

-- The current-grade functions return both (appended columns: the return
-- type changes, hence drop and create). Bodies and guards as in
-- 20261028100000_member_data_only_for_club_members.sql.
DROP FUNCTION IF EXISTS public.get_member_current_grades(integer);
CREATE FUNCTION public.get_member_current_grades(p_member_id integer)
RETURNS TABLE (
  section text,
  grade text,
  "gradeRank" integer,
  "beltColor" text,
  "isDan" boolean,
  "examDate" text,
  "nextGrade" text,
  "beltColor2" text,
  level numeric,
  stripes smallint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT DISTINCT ON (mg.section)
        mg.section,
        mg.grade,
        gd."gradeRank",
        gd."beltColor",
        gd."isDan",
        mg."examDate",
        (
            SELECT g2.grade FROM public.grade_definitions g2
            WHERE g2.section = mg.section AND g2."gradeRank" = gd."gradeRank" + 1
        ) AS "nextGrade",
        gd."beltColor2",
        gd.level,
        gd.stripes
    FROM public.member_grades mg
    JOIN public.grade_definitions gd ON gd.section = mg.section AND gd.grade = mg.grade
    WHERE mg."memberId" = p_member_id
      AND (SELECT public.can_see_member(p_member_id))
    ORDER BY mg.section, gd."gradeRank" DESC, mg."examDate" DESC;
$$;

DROP FUNCTION IF EXISTS public.get_members_current_grades();
CREATE FUNCTION public.get_members_current_grades()
RETURNS TABLE (
  "memberId" integer,
  section text,
  grade text,
  "gradeRank" integer,
  "beltColor" text,
  "isDan" boolean,
  "beltColor2" text,
  level numeric,
  stripes smallint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT DISTINCT ON (mg."memberId", mg.section)
        mg."memberId",
        mg.section,
        mg.grade,
        gd."gradeRank",
        gd."beltColor",
        gd."isDan",
        gd."beltColor2",
        gd.level,
        gd.stripes
    FROM public.member_grades mg
    JOIN public.grade_definitions gd ON gd.section = mg.section AND gd.grade = mg.grade
    WHERE (SELECT public.is_staff())
       OR mg."memberId" IN (SELECT public.club_member_ids())
    ORDER BY mg."memberId", mg.section, gd."gradeRank" DESC, mg."examDate" DESC;
$$;

REVOKE EXECUTE ON FUNCTION public.get_member_current_grades(integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_members_current_grades()       FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_member_current_grades(integer) TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.get_members_current_grades()       TO authenticated, service_role;
