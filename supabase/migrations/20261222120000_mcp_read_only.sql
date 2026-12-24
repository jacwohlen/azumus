-- The MCP server (/mcp, docs/MCP.md): AI assistants such as Claude sign in
-- with a person's Azumus account through Supabase Auth's OAuth 2.1 server
-- and read with that account's rights. The MCP server offers read tools
-- only, and the database makes sure of it: a token issued to an OAuth
-- client (its JWT carries client_id) never counts as trainer, admin,
-- examiner or TK, so every policy and function that writes through
-- is_writer(), is_admin(), is_examiner() or is_exam_manager() refuses it,
-- also when the token is used outside the MCP server. Reading stays as the
-- account may (is_staff(), is_approved_user() and my_member_ids() are
-- unchanged); the MCP server itself lets only staff accounts in.
--
-- Bodies as before (20260906130000_add_user_management.sql,
-- 20261024120000_exam_roles.sql), plus the client check.

-- Whether the request's token was issued to an OAuth client (an AI
-- assistant through /mcp), not to a sign-in in the app
CREATE OR REPLACE FUNCTION public.is_oauth_client()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT coalesce(auth.jwt() ->> 'client_id', '') <> '';
$$;

REVOKE EXECUTE ON FUNCTION public.is_oauth_client() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_oauth_client() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_writer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT public.is_oauth_client() AND EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE user_id = auth.uid()
      AND status = 'approved'
      AND role IN ('trainer', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT public.is_oauth_client() AND EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE user_id = auth.uid()
      AND status = 'approved'
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_exam_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT public.is_oauth_client() AND EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE user_id = auth.uid()
      AND status = 'approved'
      AND (role = 'admin' OR (role IN ('viewer', 'trainer') AND exam_role = 'manager'))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_examiner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT public.is_oauth_client() AND EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE user_id = auth.uid()
      AND status = 'approved'
      AND (role = 'admin' OR (role IN ('viewer', 'trainer') AND exam_role IN ('examiner', 'manager')))
  );
$$;
