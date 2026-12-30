-- Fix the "We couldn't find a member profile for this login" dead-end at its source.
--
-- Measured in production (project zrkkjgxgykpnzeginbpq, 30 Dec): ZERO auth.users rows
-- can legitimately produce 'no_profile' today — every auth identity is linked to an
-- app_admins or app_accounts row. Yet the phone on 1.2.8 still dead-ended, and Retry
-- worked. That combination has exactly one explanation: the request carried a JWT whose
-- `sub` is not an identity in THIS project. PostgREST does not check `sub` against
-- auth.users — auth.uid() simply returns whatever the token says — so the old function
-- fell through every lookup (no admin match, no account match, empty email/phone because
-- no auth.users row exists) and answered 'no_profile'. The client then treated that as a
-- definitive verdict and locked the member out until they pressed Retry, by which time the
-- real session had replaced the stale token.
--
-- The stale token survives app updates because supabase-js stores the session under the
-- NON-project-scoped key 'supabase.auth.token': a build once pointed at another Supabase
-- project leaves a session that the next build happily restores and sends. (The app now
-- filters that too — see mobile/src/lib/supabase.ts.)
--
-- This function therefore separates "this identity does not exist here" from "this identity
-- exists but has no profile row", and lets the caller declare which uid it EXPECTS so a
-- mismatched token can never be mistaken for an answer about the member being asked about.
--
-- Statuses now distinguishable by the client:
--   unauthenticated   no JWT / no sub on the request          -> transient, retry
--   uid_mismatch      token sub != p_expected_uid             -> transient, heal the session
--   unknown_identity  sub is well-formed but not in auth.users-> transient, heal the session
--   member            resolved role                           -> definitive
--   no_profile        authenticated THIS uid, profile genuinely absent -> definitive recovery screen
--
-- NOTE: adding a parameter changes the signature, so the old 0-argument function must be
-- dropped first or `select resolve_current_member_role()` becomes ambiguous (42725).
-- Grants must be re-applied after the drop, and the function stays security definer with a
-- pinned search_path exactly as before.

drop function if exists public.resolve_current_member_role();

create or replace function public.resolve_current_member_role(p_expected_uid uuid default null)
 returns jsonb
 language plpgsql
 volatile
 security definer
 set search_path = 'public'
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text := lower(btrim(coalesce((select u.email from auth.users u where u.id = v_uid), '')));
  v_phone text := public.normalize_app_mobile(coalesce((select u.phone from auth.users u where u.id = v_uid), ''));
  v_admin public.app_admins%rowtype;
  v_acct  public.app_accounts%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;

  -- The caller knows who it signed in as. If the token it sent belongs to somebody
  -- else, nothing in this function can answer a question about the caller — say so
  -- instead of reporting "no profile", which is what locked members out.
  if p_expected_uid is not null and v_uid <> p_expected_uid then
    return jsonb_build_object(
      'status', 'uid_mismatch',
      'auth_user_id', v_uid,
      'expected_user_id', p_expected_uid
    );
  end if;

  -- A well-formed sub with no auth.users row means the token was minted by another
  -- workspace (or for a deleted user). Transient by definition: this project has
  -- never heard of the identity, so it cannot possibly know about their profile.
  if not exists (select 1 from auth.users u where u.id = v_uid) then
    return jsonb_build_object('status', 'unknown_identity', 'auth_user_id', v_uid);
  end if;

  -- Admin allowlist, matched by link first then by email (links on success).
  select * into v_admin from public.app_admins a
    where a.auth_user_id = v_uid order by a.created_at limit 1;
  if found then
    update public.app_admins set last_login_at = now() where id = v_admin.id;
    return jsonb_build_object('status', 'member', 'role', 'admin', 'auth_user_id', v_uid);
  end if;

  if v_email <> '' then
    select * into v_admin from public.app_admins a
      where lower(btrim(a.email)) = v_email
        and (a.auth_user_id is null or a.auth_user_id = v_uid)
      order by a.created_at limit 1;
    if found then
      update public.app_admins
        set auth_user_id = case when v_admin.auth_user_id is null then v_uid else v_admin.auth_user_id end,
            last_login_at = now()
        where id = v_admin.id;
      return jsonb_build_object('status', 'member', 'role', 'admin', 'auth_user_id', v_uid, 'linked', 'admin_allowlist');
    end if;
  end if;

  -- Already-linked account row.
  select * into v_acct from public.app_accounts a
    where a.auth_user_id = v_uid order by a.created_at limit 1;
  if found then
    return jsonb_build_object('status', 'member', 'role', v_acct.role, 'auth_user_id', v_uid);
  end if;

  -- Self-heal an unlinked row (website / mobile-number registration) by email…
  if v_email <> '' then
    select * into v_acct from public.app_accounts a
      where a.auth_user_id is null and lower(btrim(coalesce(a.email, ''))) = v_email
      order by a.created_at limit 1;
    if found then
      update public.app_accounts set auth_user_id = v_uid, updated_at = now() where id = v_acct.id;
      return jsonb_build_object('status', 'member', 'role', v_acct.role, 'auth_user_id', v_uid, 'linked', 'email');
    end if;
  end if;

  -- …then by normalised mobile number.
  if v_phone <> '' then
    select * into v_acct from public.app_accounts a
      where a.auth_user_id is null and public.normalize_app_mobile(coalesce(a.mobile, '')) = v_phone
      order by a.created_at limit 1;
    if found then
      update public.app_accounts set auth_user_id = v_uid, updated_at = now() where id = v_acct.id;
      return jsonb_build_object('status', 'member', 'role', v_acct.role, 'auth_user_id', v_uid, 'linked', 'mobile');
    end if;
  end if;

  return jsonb_build_object('status', 'no_profile', 'auth_user_id', v_uid, 'email', v_email <> '', 'phone', v_phone <> '');
end;
$$;

-- Same surface as before: only a signed-in member may ask. An anon call would answer
-- 'unauthenticated' anyway, but there is no reason to expose the function at all.
revoke all on function public.resolve_current_member_role(uuid) from public, anon;
grant execute on function public.resolve_current_member_role(uuid) to authenticated;

comment on function public.resolve_current_member_role(uuid) is
  'Resolves the signed-in member role. Distinguishes unauthenticated / uid_mismatch / unknown_identity (all transient, client must heal the session) from no_profile (definitive). p_expected_uid lets the caller prove the token it sent is the member it is asking about.';
