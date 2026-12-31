-- Pharma Jobs Sales — Supabase Auth + app-data backend
-- Run this once in Supabase Dashboard → SQL Editor.
--
-- Supabase Auth (`auth.users`) is the only login/session authority for Job
-- Seekers, Recruiters and Admin:
-- 1) Registration first creates the Supabase Auth account with full name,
--    mobile number, correct email ID and a password of at least 6
--    characters stored as Auth user metadata for first-login profile
--    creation. Email confirmation remains ON.
-- 2) After confirming email, login accepts registered mobile OR email:
--    the profile lookup resolves mobile to the registered email and
--    Supabase Auth verifies the password. Google uses the same Auth session.
-- 3) Forgot Password uses Supabase's secure email reset link. A pre-Auth
--    profile links automatically when its owner creates the Auth account
--    once with the same registered email/mobile and confirms/logs in.
-- Job Seeker + Recruiter profiles live in public.app_accounts linked by
-- auth_user_id. Admin is an allowlist row in public.app_admins linked to a
-- manually created Supabase Auth user. Purchases/payments remain in
-- public.app_purchases for Admin Users / Purchase / Payment lists.

create schema if not exists extensions;

-- Internal validation helper only; the browser never calls it directly.
create or replace function public.is_valid_app_email(p_email text)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_local text;
  v_domain text;
  v_gmail_username text;
  v_gmail_tag text;
begin
  if char_length(v_email) = 0 or char_length(v_email) > 254 or v_email ~ '[[:space:]]' then
    return false;
  end if;

  if (char_length(v_email) - char_length(replace(v_email, '@', ''))) <> 1 then
    return false;
  end if;

  v_local := split_part(v_email, '@', 1);
  v_domain := split_part(v_email, '@', 2);

  if char_length(v_local) = 0 or char_length(v_local) > 64
     or char_length(v_domain) = 0 or char_length(v_domain) > 253
     or v_domain not like '%.%'
     or v_domain like '.%'
     or v_domain like '%.'
     or v_domain like '%..%' then
    return false;
  end if;

  if exists (
    select 1
    from unnest(string_to_array(v_domain, '.')) as labels(domain_label)
    where char_length(labels.domain_label) = 0
       or char_length(labels.domain_label) > 63
       or labels.domain_label !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'
  ) then
    return false;
  end if;

  if split_part(v_domain, '.', array_length(string_to_array(v_domain, '.'), 1))
       !~ '^([a-z]{2,}|xn--[a-z0-9-]+)$' then
    return false;
  end if;

  -- Gmail/Googlemail domains must be complete and correctly spelled.
  if (v_domain like 'gmail.%' or v_domain like 'googlemail.%'
      or v_domain in ('gamil.com', 'gmial.com', 'gmaill.com', 'gmai.com', 'gmal.com', 'gmali.com', 'gamil.co', 'gmial.co', 'gmaill.co', 'googlemai.com', 'googlemial.com'))
     and v_domain not in ('gmail.com', 'googlemail.com') then
    return false;
  end if;

  if v_domain in ('gmail.com', 'googlemail.com') then
    if (char_length(v_local) - char_length(replace(v_local, '+', ''))) > 1 or v_local like '%+' then
      return false;
    end if;

    v_gmail_username := split_part(v_local, '+', 1);
    v_gmail_tag := nullif(split_part(v_local, '+', 2), '');

    if v_gmail_tag is not null and v_gmail_tag !~ '^[a-z0-9.]+$' then
      return false;
    end if;

    return v_gmail_username ~ '^[a-z0-9.]{6,30}$'
       and v_gmail_username not like '.%'
       and v_gmail_username not like '%.'
       and v_gmail_username not like '%..%';
  end if;

  return v_local ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+(\.[a-z0-9.!#$%&''*+/=?^_`{|}~-]+)*$';
end;
$$;

revoke all on function public.is_valid_app_email(text) from public, anon, authenticated;

create table if not exists public.app_accounts (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('seeker', 'recruiter')),
  name text not null check (char_length(trim(name)) >= 3),
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  email text not null check (public.is_valid_app_email(email)),
  auth_user_id uuid references auth.users(id) on delete set null,
  profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (role, mobile)
);

alter table public.app_accounts
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;

create index if not exists app_accounts_mobile_idx on public.app_accounts (mobile);
create index if not exists app_accounts_candidate_idx
  on public.app_accounts (role, updated_at desc);
create index if not exists app_accounts_auth_user_idx
  on public.app_accounts (auth_user_id);
create unique index if not exists app_accounts_auth_role_uidx
  on public.app_accounts (auth_user_id, role)
  where auth_user_id is not null;

-- Login by email must identify one account within the selected role.
create unique index if not exists app_accounts_role_email_uidx
  on public.app_accounts (role, lower(email));

-- Strengthen installations created by an older version of this schema.
-- NOT VALID protects every new/updated row without blocking setup because of
-- a legacy row that still needs its saved email corrected through the app.
alter table public.app_accounts drop constraint if exists app_accounts_email_check;
alter table public.app_accounts
  add constraint app_accounts_email_check
  check (public.is_valid_app_email(email)) not valid;

alter table public.app_accounts enable row level security;

-- Do not expose the private account table directly to browser clients.
revoke all on table public.app_accounts from anon, authenticated;

-- Supabase Auth is the only account/password system. Permanently remove the
-- legacy custom-password RPCs from existing installations. The profile
-- lookup/link RPCs used by the current client are created in the Supabase
-- Auth-only section near the end of this schema.
drop function if exists public.find_app_accounts_by_mobile(text);
drop function if exists public.find_app_accounts_by_identifier(text);
drop function if exists public.register_app_account(text, text, text, text);
drop function if exists public.register_app_account(text, text, text, text, text);
drop function if exists public.login_app_account(text, text, text);
drop function if exists public.set_app_password(text, text, text);
drop function if exists public.reset_app_password_with_registered_details(text, text, text, text);
drop function if exists public.update_app_account_email(text, text, text, text);
drop function if exists public.update_seeker_profile(text, jsonb);
drop function if exists public.delete_app_account(text, text);

-- Recruiter candidate list: returns only anonymous job-profile data to a
-- signed-in Recruiter or the linked Admin. It never returns candidate name,
-- mobile number or email.
create or replace function public.list_anonymous_candidate_profiles()
 returns table(candidate_id text, candidate_code text, profile jsonb)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
#variable_conflict use_column
begin
  -- Access: Admin, or any logged-in member whose account has role='recruiter'.
  -- Every registered Job Seeker with a profile is listed (the earlier
  -- "fully completed profile" filter hid nearly everybody from recruiters).
  -- Personal identity is stripped: name, mobile, email, photo, resume, address, dob.
  if auth.uid() is null or not (
    public.is_current_user_admin()
    or exists (select 1 from public.app_accounts caller where caller.role = 'recruiter' and caller.auth_user_id = auth.uid())
  ) then return; end if;
  return query
  select a.id::text as candidate_id, 'MR-2026-' || (1000 + abs(hashtext(a.id::text) % 9000))::text as candidate_code,
    coalesce(a.profile, '{}'::jsonb) - 'profilePhoto' - 'resumeName' - 'resumeSize' - 'resumeType' - 'resumeUploadedAt' - 'resumeStoragePath' - 'address' - 'dob' as profile
  from public.app_accounts a
  where a.role = 'seeker'
  order by a.updated_at desc, a.created_at desc;
end;
$function$;

-- Recruiter "Contact Requests" screen: the recruiter's own requests (Admin sees
-- all) with Pending / Approved / Rejected status. A candidate's identity block
-- is returned ONLY when the request is approved (or to the Admin, who approves
-- it) — pending/rejected rows come back with contact = NULL, so the app cannot
-- reveal a phone number by accident.
create or replace function public.list_recruiter_contact_requests()
 returns table(record_id text, candidate_id text, candidate_code text, request_status text, requested_at text, recruiter_name text, recruiter_mobile text, recruiter_email text, unlocked boolean, contact jsonb, profile jsonb)
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := public.is_current_user_admin();
begin
  if v_uid is null then return; end if;

  return query
  select
    r.record_id,
    coalesce(r.payload->>'candidateId', '') as candidate_id,
    coalesce(r.payload->>'candidateCode',
            'MR-2026-' || (1000 + abs(hashtext(coalesce(r.payload->>'candidateId','0')) % 9000))::text) as candidate_code,
    case
      when lower(coalesce(r.payload->>'status','open')) in ('approved','shared','done') then 'approved'
      when lower(coalesce(r.payload->>'status','open')) = 'rejected' then 'rejected'
      else 'pending'
    end as request_status,
    coalesce(r.payload->>'requestedAt', to_char(r.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM')) as requested_at,
    coalesce(r.payload->>'recruiterName','') as recruiter_name,
    public.normalize_app_mobile(r.payload->>'mobile') as recruiter_mobile,
    lower(coalesce(r.payload->>'email','')) as recruiter_email,
    (
      v_is_admin
      or lower(coalesce(r.payload->>'status','open')) in ('approved','shared','done')
    ) as unlocked,
    case
      when v_is_admin or lower(coalesce(r.payload->>'status','open')) in ('approved','shared','done')
      then jsonb_strip_nulls(jsonb_build_object(
        'name', nullif(btrim(coalesce(c.name, '')), ''),
        -- Account column first, then any number saved inside the profile JSON,
        -- always normalised to 10 digits so Call / WhatsApp never break.
        'mobile', nullif(public.normalize_app_mobile(coalesce(nullif(c.mobile, ''), c.profile->>'mobile', c.profile->>'phone', c.profile->>'whatsapp')), ''),
        'whatsapp', nullif(public.normalize_app_mobile(coalesce(nullif(c.profile->>'whatsapp', ''), nullif(c.mobile, ''), c.profile->>'mobile', c.profile->>'phone')), ''),
        'email', nullif(lower(btrim(coalesce(nullif(c.email, ''), c.profile->>'email', ''))), ''),
        'currentRole', nullif(coalesce(c.profile->>'currentRole',''), ''),
        'company', nullif(coalesce(c.profile->>'currentCompany',''), ''),
        'resume', nullif(coalesce(c.profile->>'resumeName',''), ''),
        'resumeUrl', nullif(coalesce(c.profile->>'resumeUrl',''), '')
      ))
      else null
    end as contact,
    coalesce(c.profile, '{}'::jsonb) - 'profilePhoto' - 'resumeStoragePath' - 'address' - 'dob' as profile
  from public.app_sync_records r
  left join public.app_accounts c
    on c.id::text = r.payload->>'candidateId' and c.role = 'seeker'
  where r.collection_key = 'contact_requests'
    and (
      v_is_admin
      or exists (
        select 1 from public.app_accounts me
        where me.auth_user_id = v_uid
          and (
            me.mobile = public.normalize_app_mobile(r.payload->>'mobile')
            or lower(me.email) = lower(coalesce(r.payload->>'email',''))
          )
      )
    )
  order by
    case when lower(coalesce(r.payload->>'status','open')) = 'open' then 0 else 1 end asc,
    r.updated_at desc;
end;
$function$;

grant execute on function public.list_recruiter_contact_requests() to authenticated;
revoke all on function public.list_recruiter_contact_requests() from public, anon;


-- ─────────────────────────────────────────────────────────────────────────────
-- resolve_current_member_role()  —  the app's single source of truth for
-- "which dashboard does this login belong to?".
--
-- Returns jsonb { status, role, auth_user_id, linked? } where status is:
--   member          → definitive role ('admin' | 'recruiter' | 'seeker')
--   no_profile      → authenticated, but genuinely no account row
--   unauthenticated → the request carried no usable identity (expired token,
--                     mid-refresh) → the client MUST retry, never dead-end.
-- The earlier client used list_auth_profiles_for_current_user(), which returns
-- an EMPTY ARRAY (not an error) for both "no profile" and "identity not
-- established yet" — that ambiguity is what produced the
-- "We could not load your account role" screen on perfectly valid logins.
-- Also self-heals website/mobile-registered rows that were never linked.
-- ─────────────────────────────────────────────────────────────────────────────
-- ⚠️ Kept identical to supabase/migrations/20261230_resolve_member_role_identity_statuses.sql
--    (applied to production 30 Dec). The function gained p_expected_uid plus the
--    uid_mismatch / unknown_identity statuses so a stale token from another workspace
--    can never be reported as 'no member profile' — see mobile/src/context/auth.tsx.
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

revoke all on function public.resolve_current_member_role(uuid) from public, anon;
grant execute on function public.resolve_current_member_role(uuid) to authenticated;

comment on function public.resolve_current_member_role(uuid) is
  'Resolves the signed-in member role. Distinguishes unauthenticated / uid_mismatch / unknown_identity (all transient, client must heal the session) from no_profile (definitive). p_expected_uid lets the caller prove the token it sent is the member it is asking about.';

-- (the 0-argument revoke above was removed with the 0-argument function itself)


-- ---------------------------------------------------------------------------
-- Admin-managed data: Purchases/Payments + Admin accounts (all three roles).
-- Job Seeker and Recruiter accounts live in public.app_accounts above.
-- Admin is an allowlist row in public.app_admins linked to a Supabase Auth user.
-- The Admin dashboard reads these through the admin_list_* RPCs below.
-- ---------------------------------------------------------------------------

create table if not exists public.app_purchases (
  id uuid primary key default gen_random_uuid(),
  role text not null default 'seeker' check (role in ('seeker', 'recruiter')),
  name text not null,
  mobile text not null default '',
  email text not null default '',
  plan text not null check (plan in ('starter', 'pro')),
  amount_inr numeric(10, 2) not null check (amount_inr >= 0),
  method text not null default 'In-App',
  status text not null default 'paid' check (status in ('paid', 'pending', 'failed')),
  transaction_id text not null unique,
  purchased_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists app_purchases_mobile_idx on public.app_purchases (mobile);
create index if not exists app_purchases_recent_idx on public.app_purchases (purchased_at desc);

alter table public.app_purchases enable row level security;
revoke all on table public.app_purchases from anon, authenticated;

create table if not exists public.app_admins (
  id uuid primary key default gen_random_uuid(),
  admin_id text not null unique,
  name text not null,
  email text not null default '',
  auth_user_id uuid unique references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

alter table public.app_admins enable row level security;
revoke all on table public.app_admins from anon, authenticated;

alter table public.app_admins
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;
alter table public.app_admins
  drop column if exists password_hash;

-- Admin allowlist row only. No Admin password is seeded or stored in this
-- repository. Create the corresponding Supabase Auth user once in
-- Supabase Dashboard -> Authentication -> Users -> Add user for the
-- registered Admin email; the app links it on first successful Admin login.
insert into public.app_admins (admin_id, name, email)
values ('divakar', 'M Divakar Reddy', 'akhildivakara@gmail.com')
on conflict (admin_id) do nothing;

-- Admin account/purchase lists are provided only by the Auth-checked RPCs
-- near the end of this schema.

-- Payment-reference helpers are internal only. The browser submits the
-- reference, but the database normalizes and validates it again so a direct
-- RPC call cannot bypass the checkout rules.
create or replace function public.normalize_app_payment_reference(p_reference text)
returns text
language sql
immutable
set search_path = public
as $$
  select upper(regexp_replace(coalesce(p_reference, ''), '[\s-]+', '', 'g'));
$$;

-- Mobile payments use ONLY Google Play Billing + Razorpay (UPI / bank /
-- payment link remain valid for historical rows and the website).
create or replace function public.canonical_app_payment_method(p_method text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_method text := lower(trim(regexp_replace(coalesce(p_method, ''), '\s+', ' ', 'g')));
begin
  if v_method = 'upi' then
    return 'UPI';
  elsif v_method = 'payment link' then
    return 'Payment Link';
  elsif v_method = 'bank transfer' then
    return 'Bank Transfer';
  elsif v_method = 'razorpay' then
    return 'Razorpay';
  elsif v_method in ('google play', 'google play billing', 'play billing', 'play store') then
    return 'Google Play';
  end if;
  return null;
end;
$$;

create or replace function public.is_valid_app_payment_reference(p_method text, p_reference text)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  v_method text := lower(trim(coalesce(p_method, '')));
  v_reference text := public.normalize_app_payment_reference(p_reference);
begin
  if v_method = 'upi' then
    return v_reference ~ '^[0-9]{12}$'
       and length(replace(v_reference, left(v_reference, 1), '')) > 0;
  end if;

  if v_method = 'razorpay' then
    return v_reference ~ '^PAY_[A-Z0-9]{10,30}$';
  end if;

  if v_method = 'google play' then
    return (v_reference ~ '^GPA\.[0-9]{8,30}$')
        or (v_reference ~ '^[A-Z0-9._/:]{40,200}$');
  end if;

  return char_length(v_reference) between 6 and 100
     and v_reference ~ '^[A-Z0-9][A-Z0-9._/:]{5,99}$'
     and length(replace(v_reference, left(v_reference, 1), '')) > 0;
end;
$$;

-- Record one Starter/Pro purchase + payment (called right after checkout).
-- The purchase is recorded only for the signed-in Job Seeker's own linked
-- profile. Amount, validity and expiry are derived from the Admin-managed
-- commerce settings in the database; browser-supplied amount/expiry/status
-- cannot create a cheaper, longer or otherwise altered paid plan. A manual
-- UPI/bank reference still cannot be independently bank-verified here, so
-- Admin can revoke a bad reference later from the Payment List.
create or replace function public.record_app_purchase(
  p_role text,
  p_name text,
  p_mobile text,
  p_email text,
  p_plan text,
  p_amount numeric,
  p_method text,
  p_status text,
  p_transaction_id text,
  p_expires_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := lower(trim(coalesce(p_role, 'seeker')));
  v_mobile text := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');
  v_email text := lower(trim(coalesce(p_email, '')));
  v_plan text := lower(trim(coalesce(p_plan, '')));
  v_method text := public.canonical_app_payment_method(p_method);
  v_transaction_id text := public.normalize_app_payment_reference(p_transaction_id);
  v_status text := lower(trim(coalesce(nullif(p_status, ''), 'paid')));
  v_account public.app_accounts%rowtype;
  v_now timestamptz := now();
  v_commerce jsonb;
  v_plan_config jsonb;
  v_price numeric;
  v_validity_days integer;
  v_expiry_base timestamptz;
  v_expires_at timestamptz;
begin
  if length(v_mobile) = 12 and left(v_mobile, 2) = '91' then
    v_mobile := right(v_mobile, 10);
  end if;

  if v_uid is null or v_role <> 'seeker' or v_plan not in ('starter', 'pro') or v_method is null then
    return false;
  end if;

  select * into v_account
  from public.app_accounts a
  where a.role = 'seeker'
    and a.auth_user_id = v_uid
    and a.mobile = v_mobile
  limit 1;

  if not found or lower(v_account.email) <> v_email then
    return false;
  end if;

  select s.payload into v_commerce
  from public.app_settings s
  where s.setting_key = 'commerce'
  limit 1;

  if v_commerce is null then
    -- Fallback must match the app_settings 'commerce' row (Starter 30 / 30 days,
    -- Pro 77 / 90 days): record_app_purchase rejects p_amount <> v_price.
    v_commerce := '{"plans":{"starter":{"price":30,"validityDays":30,"enabled":true},"pro":{"price":77,"validityDays":90,"enabled":true}},"payment":{"upiEnabled":false,"paymentLinkEnabled":false,"bankEnabled":false}}'::jsonb;
  end if;

  v_plan_config := coalesce(v_commerce #> array['plans', v_plan], '{}'::jsonb);

  if lower(coalesce(v_plan_config->>'enabled', 'true')) in ('false', '0', 'no') then
    return false;
  end if;

  v_price := case
    when coalesce(v_plan_config->>'price', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then (v_plan_config->>'price')::numeric
    when v_plan = 'starter' then 30
    else 77
  end;

  v_validity_days := case
    when coalesce(v_plan_config->>'validityDays', '') ~ '^[0-9]+$'
      then least(greatest((v_plan_config->>'validityDays')::integer, 1), 3650)
    when v_plan = 'pro' then 90
    else 30
  end;

  if (v_method = 'UPI' and not (
        lower(coalesce(v_commerce #>> '{payment,upiEnabled}', 'false')) in ('true', '1', 'yes')
        and coalesce(trim(v_commerce #>> '{payment,upiId}'), '') <> ''
      ))
     or (v_method = 'Payment Link' and not (
        lower(coalesce(v_commerce #>> '{payment,paymentLinkEnabled}', 'false')) in ('true', '1', 'yes')
        and coalesce(trim(v_commerce #>> '{payment,paymentLink}'), '') <> ''
      ))
     or (v_method = 'Bank Transfer' and not (
        lower(coalesce(v_commerce #>> '{payment,bankEnabled}', 'false')) in ('true', '1', 'yes')
        and coalesce(trim(v_commerce #>> '{payment,bankDetails}'), '') <> ''
      )) then
    return false;
  end if;

  if v_status <> 'paid'
     or p_amount is null
     or p_amount <> v_price
     or not public.is_valid_app_payment_reference(v_method, v_transaction_id) then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtext('app_purchase:' || v_account.mobile || ':' || v_plan));

  -- A UPI/UTR/payment reference can activate only one purchase, even if a
  -- caller changes letter case or adds spaces/hyphens.
  if exists (
    select 1
    from public.app_purchases existing_purchase
    where public.normalize_app_payment_reference(existing_purchase.transaction_id) = v_transaction_id
  ) then
    return false;
  end if;

  select max(existing_purchase.expires_at) into v_expiry_base
  from public.app_purchases existing_purchase
  where existing_purchase.role = 'seeker'
    and existing_purchase.mobile = v_account.mobile
    and existing_purchase.plan = v_plan
    and existing_purchase.status = 'paid'
    and existing_purchase.expires_at > v_now;

  v_expires_at := coalesce(v_expiry_base, v_now) + make_interval(days => v_validity_days);

  insert into public.app_purchases (role, name, mobile, email, plan, amount_inr, method, status, transaction_id, expires_at)
  values (
    'seeker',
    v_account.name,
    v_account.mobile,
    lower(v_account.email),
    v_plan,
    v_price,
    v_method,
    'paid',
    v_transaction_id,
    v_expires_at
  );

  return true;
end;
$$;

-- One Job Seeker's synced Starter/Pro purchases, used to restore the active
-- paid plan automatically on every signed-in device and remove it at expiry.
-- Only the linked owner can read the mobile's purchase history.
create or replace function public.list_app_purchases_for_mobile(p_mobile text)
returns table (
  id text,
  role text,
  name text,
  mobile text,
  email text,
  plan text,
  amount_inr numeric,
  method text,
  status text,
  transaction_id text,
  purchased_at timestamptz,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with normalized as (
    select case
      when length(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g')) = 12
        and left(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 2) = '91'
      then right(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 10)
      else regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g')
    end as mobile
  )
  select p.id::text, p.role, p.name, p.mobile, p.email, p.plan, p.amount_inr, p.method, p.status, p.transaction_id, p.purchased_at, p.expires_at
  from public.app_purchases p
  cross join normalized n
  where p.role = 'seeker'
    and p.mobile = n.mobile
    and auth.uid() is not null
    and exists (
      select 1
      from public.app_accounts a
      where a.role = 'seeker'
        and a.auth_user_id = auth.uid()
        and a.mobile = n.mobile
    )
  order by p.purchased_at desc;
$$;

-- Permanently remove the legacy public-table Admin password/list RPCs from
-- existing installations. Admin identity and Admin lists use Supabase Auth
-- plus the Auth-checked RPCs near the end of this schema.
drop function if exists public.admin_list_accounts();
drop function if exists public.admin_list_purchases();
drop function if exists public.admin_login(text, text);
drop function if exists public.admin_change_password(text, text, text);
drop function if exists public.admin_reset_password_with_registered_details(text, text, text);
revoke all on function public.normalize_app_payment_reference(text) from public, anon, authenticated;
revoke all on function public.canonical_app_payment_method(text) from public, anon, authenticated;
revoke all on function public.is_valid_app_payment_reference(text, text) from public, anon, authenticated;
revoke all on function public.record_app_purchase(text, text, text, text, text, numeric, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.list_app_purchases_for_mobile(text) from public, anon, authenticated;
grant execute on function public.record_app_purchase(text, text, text, text, text, numeric, text, text, text, timestamptz) to authenticated;
grant execute on function public.list_app_purchases_for_mobile(text) to authenticated;
revoke all on function public.list_anonymous_candidate_profiles() from public, anon, authenticated;
grant execute on function public.list_anonymous_candidate_profiles() to authenticated;

-- ---------------------------------------------------------------------------
-- Google Play Billing (Bubblewrap TWA / Digital Goods API)
--
-- The browser receives a Google purchase token from Play, but it can never
-- grant a plan by itself. The Supabase Edge Function
-- `verify-google-play-purchase` validates the signed-in Job Seeker, calls the
-- Google Play Developer API with a server-only service account, and only then
-- calls the service-role-only RPC below. This private ledger stores the raw
-- purchase token solely so the server can re-check subscriptions later; raw
-- tokens must never be returned by browser/Admin RPCs or shown in Admin lists.
-- Admin lists receive only the Google order ID through public.app_purchases.
-- ---------------------------------------------------------------------------

create table if not exists public.app_google_play_purchases (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  account_mobile text not null,
  account_email text not null default '',
  plan text not null check (plan in ('starter', 'pro')),
  product_id text not null check (char_length(product_id) between 1 and 160),
  product_type text not null check (product_type in ('subscription', 'one-time')),
  purchase_token_hash text not null unique check (purchase_token_hash ~ '^[a-f0-9]{64}$'),
  purchase_token text not null check (char_length(purchase_token) between 10 and 10000),
  linked_purchase_token_hash text check (
    linked_purchase_token_hash is null or linked_purchase_token_hash ~ '^[a-f0-9]{64}$'
  ),
  order_id text,
  latest_successful_order_id text,
  app_purchase_id uuid references public.app_purchases(id) on delete set null,
  google_state text not null default '',
  entitlement_status text not null default 'pending' check (entitlement_status in ('paid', 'pending', 'failed')),
  acknowledged boolean not null default false,
  consumed boolean not null default false,
  purchased_at timestamptz,
  expires_at timestamptz,
  finalized_at timestamptz,
  last_verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists app_google_play_purchases_user_idx
  on public.app_google_play_purchases (auth_user_id, purchased_at desc);
create index if not exists app_google_play_purchases_order_idx
  on public.app_google_play_purchases (order_id);
create index if not exists app_google_play_purchases_expiry_idx
  on public.app_google_play_purchases (entitlement_status, expires_at);

alter table public.app_google_play_purchases enable row level security;
revoke all on table public.app_google_play_purchases from public, anon, authenticated;
grant select, insert, update, delete on table public.app_google_play_purchases to service_role;

comment on table public.app_google_play_purchases is
  'Private server-only Google Play purchase-token ledger. Raw tokens are required for server sync and must never be returned to browser/Admin RPCs.';
comment on column public.app_google_play_purchases.purchase_token is
  'Sensitive Google Play purchase token. Service-role server code only; never expose to the browser or Admin UI.';

-- Apply one Google-verified purchase to the signed-in Job Seeker account.
-- The caller is the Edge Function using service_role after it has verified the
-- token with Google. Product -> plan/type, price and one-time validity are
-- derived from Admin commerce settings in the database. Subscription expiry
-- and state come from Google. Token/order reuse by another account is raised
-- as an error instead of silently transferring entitlement.
create or replace function public.apply_google_play_purchase(
  p_auth_user_id uuid,
  p_product_id text,
  p_purchase_token_hash text,
  p_purchase_token text,
  p_linked_purchase_token_hash text,
  p_order_id text,
  p_latest_successful_order_id text,
  p_google_state text,
  p_entitlement_status text,
  p_acknowledged boolean,
  p_consumed boolean,
  p_purchased_at timestamptz,
  p_expires_at timestamptz
)
returns table (
  id text,
  role text,
  name text,
  mobile text,
  email text,
  plan text,
  amount_inr numeric,
  method text,
  status text,
  transaction_id text,
  purchased_at timestamptz,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_product_id text := lower(trim(coalesce(p_product_id, '')));
  v_token_hash text := lower(trim(coalesce(p_purchase_token_hash, '')));
  v_linked_token_hash text := nullif(lower(trim(coalesce(p_linked_purchase_token_hash, ''))), '');
  v_order_id text := nullif(trim(coalesce(p_order_id, '')), '');
  v_latest_successful_order_id text := coalesce(nullif(trim(coalesce(p_latest_successful_order_id, '')), ''), v_order_id);
  v_status text := lower(trim(coalesce(p_entitlement_status, '')));
  v_google_state text := trim(coalesce(p_google_state, ''));
  v_purchased_at timestamptz := coalesce(p_purchased_at, v_now);
  v_account public.app_accounts%rowtype;
  v_commerce jsonb;
  v_google_config jsonb;
  v_plan_config jsonb;
  v_plan text;
  v_product_type text;
  v_method text;
  v_price numeric;
  v_validity_days integer;
  v_existing public.app_google_play_purchases%rowtype;
  v_existing_found boolean := false;
  v_app_purchase public.app_purchases%rowtype;
  v_app_purchase_id uuid;
  v_expires_at timestamptz;
  v_expiry_base timestamptz;
begin
  if p_auth_user_id is null
     or v_product_id = ''
     or v_token_hash !~ '^[a-f0-9]{64}$'
     or char_length(coalesce(p_purchase_token, '')) < 10
     or char_length(coalesce(p_purchase_token, '')) > 10000
     or v_status not in ('paid', 'pending', 'failed') then
    raise exception 'Invalid Google Play purchase verification payload.' using errcode = '22023';
  end if;

  select * into v_account
  from public.app_accounts a
  where a.role = 'seeker'
    and a.auth_user_id = p_auth_user_id
  limit 1;

  if not found then
    raise exception 'Google Play purchases can be linked only to a signed-in Job Seeker account.' using errcode = '42501';
  end if;

  select st.payload into v_commerce
  from public.app_settings st
  where st.setting_key = 'commerce'
  limit 1;

  if v_commerce is null then
    raise exception 'Google Play Billing is not configured in Payment Settings.' using errcode = '22023';
  end if;

  v_google_config := coalesce(v_commerce #> '{payment,googlePlay}', '{}'::jsonb);

  if lower(coalesce(v_google_config->>'enabled', 'false')) not in ('true', '1', 'yes') then
    raise exception 'Google Play Billing is not switched ON in Payment Settings.' using errcode = '22023';
  end if;

  if v_product_id = nullif(lower(trim(coalesce(v_google_config->>'starterSubscriptionId', ''))), '') then
    v_plan := 'starter';
    v_product_type := 'subscription';
  elsif v_product_id = nullif(lower(trim(coalesce(v_google_config->>'starterOneTimeId', ''))), '') then
    v_plan := 'starter';
    v_product_type := 'one-time';
  elsif v_product_id = nullif(lower(trim(coalesce(v_google_config->>'proSubscriptionId', ''))), '') then
    v_plan := 'pro';
    v_product_type := 'subscription';
  elsif v_product_id = nullif(lower(trim(coalesce(v_google_config->>'proOneTimeId', ''))), '') then
    v_plan := 'pro';
    v_product_type := 'one-time';
  else
    raise exception 'This Google Play product is not configured for Pharma Jobs Sales.' using errcode = '22023';
  end if;

  v_plan_config := coalesce(v_commerce #> array['plans', v_plan], '{}'::jsonb);
  v_price := case
    when coalesce(v_plan_config->>'price', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then (v_plan_config->>'price')::numeric
    when v_plan = 'starter' then 30
    else 77
  end;
  v_validity_days := case
    when coalesce(v_plan_config->>'validityDays', '') ~ '^[0-9]+$'
      then least(greatest((v_plan_config->>'validityDays')::integer, 1), 3650)
    when v_plan = 'pro' then 90
    else 30
  end;
  v_method := case
    when v_product_type = 'subscription' then 'Google Play Subscription'
    else 'Google Play One-Time'
  end;

  perform pg_advisory_xact_lock(hashtext('google_play_token:' || v_token_hash));
  if v_linked_token_hash is not null then
    perform pg_advisory_xact_lock(hashtext('google_play_token:' || v_linked_token_hash));
  end if;
  perform pg_advisory_xact_lock(hashtext('app_purchase:' || v_account.mobile || ':' || v_plan));

  select * into v_existing
  from public.app_google_play_purchases gp
  where gp.purchase_token_hash = v_token_hash
  for update;
  v_existing_found := found;

  if not v_existing_found and v_linked_token_hash is not null then
    select * into v_existing
    from public.app_google_play_purchases gp
    where gp.purchase_token_hash = v_linked_token_hash
    for update;
    v_existing_found := found;
  end if;

  if v_existing_found then
    if v_existing.auth_user_id <> p_auth_user_id then
      raise exception 'This Google Play purchase is already linked to another Pharma Jobs Sales account.' using errcode = '42501';
    end if;
    if v_existing.product_id <> v_product_id or v_existing.product_type <> v_product_type or v_existing.plan <> v_plan then
      raise exception 'This Google Play purchase does not match the configured product for this account.' using errcode = '22023';
    end if;
  end if;

  if v_order_id is not null then
    select * into v_app_purchase
    from public.app_purchases ap
    where ap.transaction_id = v_order_id
    limit 1;

    if found then
      if v_app_purchase.role <> 'seeker'
         or v_app_purchase.mobile <> v_account.mobile
         or v_app_purchase.plan <> v_plan
         or v_app_purchase.method <> v_method then
        raise exception 'This Google Play order is already linked to another payment record.' using errcode = '42501';
      end if;
      v_app_purchase_id := v_app_purchase.id;
    end if;
  end if;

  if v_app_purchase_id is null
     and v_existing_found
     and v_existing.app_purchase_id is not null
     and (v_product_type = 'one-time' or coalesce(v_existing.order_id, '') = coalesce(v_order_id, '')) then
    select * into v_app_purchase
    from public.app_purchases ap
    where ap.id = v_existing.app_purchase_id
    limit 1;

    if found then
      if v_app_purchase.role <> 'seeker'
         or v_app_purchase.mobile <> v_account.mobile
         or v_app_purchase.plan <> v_plan
         or v_app_purchase.method <> v_method then
        raise exception 'This Google Play purchase record does not match this account.' using errcode = '42501';
      end if;
      v_app_purchase_id := v_app_purchase.id;
      v_order_id := coalesce(v_order_id, v_app_purchase.transaction_id);
      v_latest_successful_order_id := coalesce(v_latest_successful_order_id, v_order_id);
    end if;
  end if;

  if v_product_type = 'subscription' then
    v_expires_at := p_expires_at;
    if v_status in ('paid', 'pending') and v_expires_at is null then
      raise exception 'Google did not return a subscription expiry for this purchase.' using errcode = '22023';
    end if;
  elsif v_app_purchase_id is not null then
    if v_status = 'paid' and v_app_purchase.status <> 'paid' then
      select max(ap.expires_at) into v_expiry_base
      from public.app_purchases ap
      where ap.id <> v_app_purchase_id
        and ap.role = 'seeker'
        and ap.mobile = v_account.mobile
        and ap.plan = v_plan
        and ap.status = 'paid'
        and ap.expires_at > v_now;
      v_expires_at := coalesce(v_expiry_base, v_now) + make_interval(days => v_validity_days);
    else
      v_expires_at := v_app_purchase.expires_at;
    end if;
  elsif v_status in ('paid', 'pending') then
    select max(ap.expires_at) into v_expiry_base
    from public.app_purchases ap
    where ap.role = 'seeker'
      and ap.mobile = v_account.mobile
      and ap.plan = v_plan
      and ap.status = 'paid'
      and ap.expires_at > v_now;
    v_expires_at := coalesce(v_expiry_base, v_now) + make_interval(days => v_validity_days);
  else
    v_expires_at := p_expires_at;
  end if;

  if v_app_purchase_id is not null then
    update public.app_purchases ap
    set role = 'seeker',
        name = v_account.name,
        mobile = v_account.mobile,
        email = lower(v_account.email),
        plan = v_plan,
        amount_inr = v_price,
        method = v_method,
        status = v_status,
        expires_at = v_expires_at
    where ap.id = v_app_purchase_id
    returning * into v_app_purchase;
  elsif v_status in ('paid', 'pending') then
    if v_order_id is null then
      raise exception 'Google did not return an order ID for this purchase.' using errcode = '22023';
    end if;

    insert into public.app_purchases (
      role, name, mobile, email, plan, amount_inr, method, status,
      transaction_id, purchased_at, expires_at
    ) values (
      'seeker',
      v_account.name,
      v_account.mobile,
      lower(v_account.email),
      v_plan,
      v_price,
      v_method,
      v_status,
      v_order_id,
      case when v_existing_found and v_product_type = 'subscription' then v_now else v_purchased_at end,
      v_expires_at
    )
    returning * into v_app_purchase;
    v_app_purchase_id := v_app_purchase.id;
  end if;

  if v_existing_found then
    update public.app_google_play_purchases gp
    set auth_user_id = p_auth_user_id,
        account_mobile = v_account.mobile,
        account_email = lower(v_account.email),
        plan = v_plan,
        product_id = v_product_id,
        product_type = v_product_type,
        purchase_token_hash = v_token_hash,
        purchase_token = p_purchase_token,
        linked_purchase_token_hash = coalesce(v_linked_token_hash, gp.linked_purchase_token_hash),
        order_id = coalesce(v_order_id, gp.order_id),
        latest_successful_order_id = coalesce(v_latest_successful_order_id, gp.latest_successful_order_id),
        app_purchase_id = coalesce(v_app_purchase_id, gp.app_purchase_id),
        google_state = case when v_google_state = '' then gp.google_state else v_google_state end,
        entitlement_status = v_status,
        acknowledged = gp.acknowledged or coalesce(p_acknowledged, false),
        consumed = gp.consumed or coalesce(p_consumed, false),
        purchased_at = coalesce(gp.purchased_at, v_purchased_at),
        expires_at = coalesce(v_expires_at, gp.expires_at),
        finalized_at = case
          when gp.acknowledged or gp.consumed or coalesce(p_acknowledged, false) or coalesce(p_consumed, false)
            then coalesce(gp.finalized_at, v_now)
          else gp.finalized_at
        end,
        last_verified_at = v_now,
        updated_at = v_now
    where gp.id = v_existing.id;
  else
    insert into public.app_google_play_purchases (
      auth_user_id, account_mobile, account_email, plan, product_id, product_type,
      purchase_token_hash, purchase_token, linked_purchase_token_hash, order_id,
      latest_successful_order_id, app_purchase_id, google_state, entitlement_status,
      acknowledged, consumed, purchased_at, expires_at, finalized_at, last_verified_at
    ) values (
      p_auth_user_id,
      v_account.mobile,
      lower(v_account.email),
      v_plan,
      v_product_id,
      v_product_type,
      v_token_hash,
      p_purchase_token,
      v_linked_token_hash,
      v_order_id,
      v_latest_successful_order_id,
      v_app_purchase_id,
      v_google_state,
      v_status,
      coalesce(p_acknowledged, false),
      coalesce(p_consumed, false),
      v_purchased_at,
      v_expires_at,
      case when coalesce(p_acknowledged, false) or coalesce(p_consumed, false) then v_now else null end,
      v_now
    );
  end if;

  if v_app_purchase_id is not null then
    return query
    select ap.id::text, ap.role, ap.name, ap.mobile, ap.email, ap.plan,
           ap.amount_inr, ap.method, ap.status, ap.transaction_id,
           ap.purchased_at, ap.expires_at
    from public.app_purchases ap
    where ap.id = v_app_purchase_id;
  end if;

  return;
end;
$$;

-- Mark Google finalization after the Edge Function acknowledges a
-- subscription or consumes a one-time product through the Play Developer API.
create or replace function public.mark_google_play_purchase_finalized(
  p_auth_user_id uuid,
  p_purchase_token_hash text,
  p_acknowledged boolean,
  p_consumed boolean,
  p_google_state text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_count integer;
  v_now timestamptz := now();
begin
  update public.app_google_play_purchases gp
  set acknowledged = gp.acknowledged or coalesce(p_acknowledged, false),
      consumed = gp.consumed or coalesce(p_consumed, false),
      google_state = case
        when trim(coalesce(p_google_state, '')) = '' then gp.google_state
        else trim(p_google_state)
      end,
      finalized_at = case
        when gp.acknowledged or gp.consumed or coalesce(p_acknowledged, false) or coalesce(p_consumed, false)
          then coalesce(gp.finalized_at, v_now)
        else gp.finalized_at
      end,
      last_verified_at = v_now,
      updated_at = v_now
  where gp.auth_user_id = p_auth_user_id
    and gp.purchase_token_hash = lower(trim(coalesce(p_purchase_token_hash, '')));

  get diagnostics updated_count = row_count;
  return updated_count > 0;
end;
$$;

revoke all on function public.apply_google_play_purchase(uuid, text, text, text, text, text, text, text, text, boolean, boolean, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.mark_google_play_purchase_finalized(uuid, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.apply_google_play_purchase(uuid, text, text, text, text, text, text, text, text, boolean, boolean, timestamptz, timestamptz) to service_role;
grant execute on function public.mark_google_play_purchase_finalized(uuid, text, boolean, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- Cross-device app collections: live vacancies, pending approvals, support
-- tickets, and Job Seeker account-deletion requests. Records keep the app's
-- JSON payload plus a stable position so list order is preserved across
-- devices. Direct table access stays revoked; the app uses these RPCs.
-- ---------------------------------------------------------------------------

create table if not exists public.app_sync_records (
  collection_key text not null check (collection_key in ('jobs', 'pending_jobs', 'support_tickets', 'deletion_requests', 'contact_requests')),
  record_id text not null check (char_length(record_id) between 1 and 160),
  record_position integer not null default 0 check (record_position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (collection_key, record_id)
);

create index if not exists app_sync_records_collection_position_idx
  on public.app_sync_records (collection_key, record_position, updated_at desc);

alter table public.app_sync_records enable row level security;
revoke all on table public.app_sync_records from public, anon, authenticated;

create or replace function public.list_app_sync_records(p_collection_key text)
 returns table(record_id text, record_position integer, payload jsonb, updated_at timestamp with time zone, created_at timestamp with time zone)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := public.is_current_user_admin();
begin
  if p_collection_key not in ('jobs', 'pending_jobs', 'support_tickets', 'deletion_requests', 'contact_requests')
     or v_uid is null then
    return;
  end if;

  if p_collection_key = 'jobs' then
    return query
    select r.record_id, r.record_position, r.payload, r.updated_at, r.created_at
    from public.app_sync_records r
    where r.collection_key = 'jobs'
    order by r.record_position asc, r.updated_at desc;
    return;
  end if;

  if p_collection_key = 'pending_jobs' then
    -- Unapproved vacancies and their hiring contacts: Admin sees all; the
    -- submitter sees their OWN submissions (to track approval status).
    if not v_is_admin then
      return query
      select r.record_id, r.record_position, r.payload, r.updated_at, r.created_at
      from public.app_sync_records r
      where r.collection_key = 'pending_jobs'
        and exists (
          select 1 from public.app_accounts a
          where a.auth_user_id = v_uid
            and (
              a.mobile = public.normalize_app_mobile(r.payload->>'mobile')
              -- A vacancy may carry the poster's own number only under 'phone' (recruiter
              -- posts, older builds). Match that too, or the member who just posted a
              -- vacancy sees an empty "Pending for Approval" list until Admin acts.
              -- app_accounts.mobile is NOT NULL and always 10 digits, so an empty
              -- payload number can never match by accident.
              or a.mobile = nullif(public.normalize_app_mobile(r.payload->>'phone'), '')
              or lower(a.email) = nullif(lower(trim(coalesce(r.payload->>'email', ''))), '')
            )
        );
    else
      return query
      select r.record_id, r.record_position, r.payload, r.updated_at, r.created_at
      from public.app_sync_records r
      where r.collection_key = 'pending_jobs'
      order by r.record_position asc, r.updated_at desc;
    end if;
    return;
  end if;

  return query
  select r.record_id, r.record_position, r.payload, r.updated_at, r.created_at
  from public.app_sync_records r
  where r.collection_key = p_collection_key
    and (
      v_is_admin
      or exists (
        select 1
        from public.app_accounts a
        where a.auth_user_id = v_uid
          and (
            a.mobile = public.normalize_app_mobile(r.payload->>'mobile')
            or lower(a.email) = lower(coalesce(r.payload->>'email', ''))
          )
      )
    )
  order by r.record_position asc, r.updated_at desc;
end;
$function$;

create or replace function public.upsert_app_sync_record(p_collection_key text, p_record_id text, p_position integer, p_payload jsonb)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_record_id text := trim(coalesce(p_record_id, '')); v_uid uuid := auth.uid(); v_is_admin boolean := public.is_current_user_admin();
  v_existing_payload jsonb; v_payload_mobile text := public.normalize_app_mobile(p_payload->>'mobile'); v_payload_email text := lower(trim(coalesce(p_payload->>'email', '')));
  v_existing_mobile text := ''; v_existing_email text := ''; v_owns_payload boolean := false; v_owns_existing boolean := false;
begin
  if p_collection_key not in ('jobs', 'pending_jobs', 'support_tickets', 'deletion_requests', 'contact_requests') or char_length(v_record_id) not between 1 and 160 or p_position is null or p_position < 0 or p_payload is null or jsonb_typeof(p_payload) <> 'object' or coalesce(p_payload->>'id', '') <> v_record_id or pg_column_size(p_payload) > 262144 then return false; end if;
  select r.payload into v_existing_payload from public.app_sync_records r where r.collection_key = p_collection_key and r.record_id = v_record_id;
  if v_existing_payload is not null then v_existing_mobile := public.normalize_app_mobile(v_existing_payload->>'mobile'); v_existing_email := lower(trim(coalesce(v_existing_payload->>'email', ''))); end if;
  if v_uid is not null then
    v_owns_payload := exists (select 1 from public.app_accounts a where a.auth_user_id = v_uid and (a.mobile = v_payload_mobile or lower(a.email) = v_payload_email));
    v_owns_existing := v_existing_payload is not null and exists (select 1 from public.app_accounts a where a.auth_user_id = v_uid and (a.mobile = v_existing_mobile or lower(a.email) = v_existing_email));
  end if;
  if not v_is_admin then
    if p_collection_key = 'jobs' then return false;
    elsif p_collection_key = 'pending_jobs' then
      if v_uid is null then return false; end if;
      if v_existing_payload is not null and v_existing_payload <> p_payload then return false; end if;
    elsif p_collection_key = 'support_tickets' then
      if v_existing_payload is null then
        if v_payload_mobile !~ '^[6-9][0-9]{9}$' or v_payload_email = '' or coalesce(p_payload->>'status', 'open') <> 'open' then return false; end if;
        p_payload := jsonb_set(p_payload, '{status}', '"open"'::jsonb, true);
      elsif v_uid is null or not v_owns_existing or v_existing_payload <> p_payload then return false; end if;
    elsif p_collection_key = 'deletion_requests' then
      if v_uid is null or not v_owns_payload then return false; end if;
      if v_existing_payload is null then
        if coalesce(p_payload->>'status', 'pending') <> 'pending' then return false; end if;
        p_payload := jsonb_set(p_payload, '{status}', '"pending"'::jsonb, true);
      elsif not v_owns_existing or v_existing_payload <> p_payload then return false; end if;
    elsif p_collection_key = 'contact_requests' then
      -- Recruiter → Admin request to reveal one candidate's contact details.
      if v_uid is null or not v_owns_payload then return false; end if;
      if v_existing_payload is null then
        if coalesce(p_payload->>'status', 'open') <> 'open' then return false; end if;
        p_payload := jsonb_set(p_payload, '{status}', '"open"'::jsonb, true);
      elsif not v_owns_existing or v_existing_payload <> p_payload then return false; end if;
    end if;
  end if;
  insert into public.app_sync_records (collection_key, record_id, record_position, payload) values (p_collection_key, v_record_id, p_position, p_payload)
  on conflict (collection_key, record_id) do update set record_position = excluded.record_position, payload = excluded.payload, updated_at = now();
  return true;
end;
$function$;

create or replace function public.delete_app_sync_record(p_collection_key text, p_record_id text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_record_id text := trim(coalesce(p_record_id, '')); v_uid uuid := auth.uid(); v_is_admin boolean := public.is_current_user_admin(); v_existing_payload jsonb; v_owns_existing boolean := false; v_owns_number boolean := false; deleted_count integer;
begin
  -- Delete/close a record: Admin for any collection; a member may withdraw their own
  -- deletion request, contact request, or vacancy (see the ownership rules below).
  if p_collection_key not in ('jobs', 'pending_jobs', 'support_tickets', 'deletion_requests', 'contact_requests') or char_length(v_record_id) not between 1 and 160 or v_uid is null then return false; end if;
  select r.payload into v_existing_payload from public.app_sync_records r where r.collection_key = p_collection_key and r.record_id = v_record_id;
  if v_existing_payload is null then return false; end if;
  v_owns_existing := exists (select 1 from public.app_accounts a where a.auth_user_id = v_uid and (a.mobile = public.normalize_app_mobile(v_existing_payload->>'mobile') or a.mobile = nullif(public.normalize_app_mobile(v_existing_payload->>'phone'), '') or lower(a.email) = nullif(lower(trim(coalesce(v_existing_payload->>'email', ''))), '')));
  -- A published vacancy is only removable by the NUMBER it was posted with: a shared
  -- company HR email must not let one member delete another member's live listing.
  v_owns_number := exists (select 1 from public.app_accounts a where a.auth_user_id = v_uid and (a.mobile = public.normalize_app_mobile(v_existing_payload->>'mobile') or a.mobile = nullif(public.normalize_app_mobile(v_existing_payload->>'phone'), '')));
  -- A member may withdraw their own deletion/contact request, and (owner ask) a recruiter
  -- may DELETE a vacancy they posted themselves: still awaiting approval
  -- ('pending_jobs') or already published ('jobs'). Ownership means the record's own
  -- mobile/phone/email matches the member's app_accounts row; every other member,
  -- including other recruiters, still gets false. Admin keeps full rights.
  if not v_is_admin then
    if p_collection_key = 'jobs' then
      if not v_owns_number then return false; end if;
    elsif not (p_collection_key in ('deletion_requests', 'contact_requests', 'pending_jobs') and v_owns_existing) then
      return false;
    end if;
  end if;
  delete from public.app_sync_records where collection_key = p_collection_key and record_id = v_record_id;
  get diagnostics deleted_count = row_count; return deleted_count > 0;
end;
$function$;

revoke all on function public.list_app_sync_records(text) from public, anon, authenticated;
revoke all on function public.upsert_app_sync_record(text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.delete_app_sync_record(text, text) from public, anon, authenticated;

-- Reads/deletes require a Supabase Auth session. Upsert stays callable by
-- anon only so a guest can create a new support ticket; the function body
-- rejects every other anonymous collection/record operation.
-- A recruiter editing a vacancy they posted themselves (owner ask). upsert_app_sync_record
-- cannot do this on purpose: it rejects any payload change from a non-admin, and it refuses
-- non-admin writes to the published 'jobs' collection entirely — that is what keeps every
-- listing exactly what Admin approved. This function is the narrow exception: the SAME
-- allowlist of posting fields, an owner check on the record's OWN number (never a shared
-- company HR email), and nothing else about the record can be touched.
create or replace function public.update_own_vacancy(p_collection_key text, p_record_id text, p_patch jsonb)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_record_id text := trim(coalesce(p_record_id, '')); v_uid uuid := auth.uid();
  v_existing jsonb; v_patch jsonb; v_phone text := '';
begin
  if p_collection_key not in ('jobs', 'pending_jobs') or char_length(v_record_id) not between 1 and 160
     or v_uid is null or p_patch is null or jsonb_typeof(p_patch) <> 'object' or pg_column_size(p_patch) > 262144 then
    return 'forbidden';
  end if;
  select r.payload into v_existing from public.app_sync_records r
   where r.collection_key = p_collection_key and r.record_id = v_record_id;
  if v_existing is null then return 'not_found'; end if;
  -- Ownership by NUMBER only: the record's mobile/phone must be the member's own account
  -- mobile. A company HR email shared by several accounts must never grant an edit.
  if not public.is_current_user_admin() and not exists (
        select 1 from public.app_accounts a
        where a.auth_user_id = v_uid
          and (a.mobile = public.normalize_app_mobile(v_existing->>'mobile')
               or a.mobile = nullif(public.normalize_app_mobile(v_existing->>'phone'), ''))
      ) then
    return 'not_owner';
  end if;
  -- Fixed field allowlist; blank values are dropped so an edit cannot erase a required
  -- field, and no client-supplied key can reach verified / posted / postedBy / id / status.
  select coalesce(jsonb_object_agg(k, p_patch -> k), '{}'::jsonb) into v_patch
  from unnest(array['title','company','division','hq','state','exp','ctc','qual','type','desc',
                    'vacancies','skills','perks','contactPerson','phone','email','urgent']) k
  where p_patch ? k and jsonb_typeof(p_patch -> k) <> 'null' and btrim(coalesce(p_patch ->> k, '')) <> '';
  v_phone := public.normalize_app_mobile(v_patch ->> 'phone');
  if v_patch ? 'phone' then
    -- The contact number is the ownership key, so it is validated instead of trusted:
    -- a blank value is rejected (it would otherwise wipe the listing's contact), and a
    -- recruiter can only move a vacancy onto a number that is THEIR OWN account — that
    -- is what keeps an edit from transferring the record to another member.
    if v_phone !~ '^[6-9][0-9]{9}$' then return 'bad_phone'; end if;
    if not public.is_current_user_admin() and not exists (
         select 1 from public.app_accounts a where a.auth_user_id = v_uid and a.mobile = v_phone
       ) then
      return 'not_owner';
    end if;
    v_patch := jsonb_set(v_patch, '{phone}', to_jsonb(v_phone), true);
    v_patch := jsonb_set(v_patch, '{mobile}', to_jsonb(v_phone), true);
  end if;
  if v_patch = '{}'::jsonb then return 'nothing_to_change'; end if;
  update public.app_sync_records
     set payload = v_existing || (v_patch || jsonb_build_object('id', v_record_id, 'editedAt', to_char(now(), 'YYYY-MM-DD HH24:MI:SS'))),
         updated_at = now()
   where collection_key = p_collection_key and record_id = v_record_id;
  return 'ok';
end;
$function$;

revoke all on function public.list_app_sync_records(text) from public, anon, authenticated;
revoke all on function public.upsert_app_sync_record(text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.delete_app_sync_record(text, text) from public, anon, authenticated;
revoke all on function public.update_own_vacancy(text, text, jsonb) from public, anon, authenticated;

-- Reads/deletes require a Supabase Auth session. Upsert stays callable by
-- anon only so a guest can create a new support ticket; the function body
-- rejects every other anonymous collection/record operation.
grant execute on function public.list_app_sync_records(text) to authenticated;
grant execute on function public.upsert_app_sync_record(text, text, integer, jsonb) to anon, authenticated;
grant execute on function public.delete_app_sync_record(text, text) to authenticated;
grant execute on function public.update_own_vacancy(text, text, jsonb) to authenticated;

-- Per-account Job Seeker/Recruiter activity state: saved jobs, applied jobs,
-- candidate interests, and same-day sponsored/free reveal usage. The composite
-- foreign key removes this state automatically when the account is deleted.
create table if not exists public.app_user_states (
  role text not null check (role in ('seeker', 'recruiter')),
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (role, mobile),
  foreign key (role, mobile) references public.app_accounts (role, mobile) on delete cascade
);

alter table public.app_user_states enable row level security;
revoke all on table public.app_user_states from public, anon, authenticated;

create or replace function public.get_app_user_state(
  p_role text,
  p_mobile text
)
returns table (
  payload jsonb,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select s.payload, s.updated_at
  from public.app_user_states s
  where s.role = p_role
    and s.mobile = regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g')
    and auth.uid() is not null
    and exists (
      select 1
      from public.app_accounts a
      where a.role = s.role
        and a.mobile = s.mobile
        and a.auth_user_id = auth.uid()
    );
$$;

create or replace function public.set_app_user_state(
  p_role text,
  p_mobile text,
  p_payload jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mobile text := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');
begin
  if length(v_mobile) = 12 and left(v_mobile, 2) = '91' then
    v_mobile := right(v_mobile, 10);
  end if;

  if p_role not in ('seeker', 'recruiter')
     or v_mobile !~ '^[6-9][0-9]{9}$'
     or p_payload is null
     or jsonb_typeof(p_payload) <> 'object'
     or pg_column_size(p_payload) > 262144
     or auth.uid() is null
     or not exists (
       select 1
       from public.app_accounts a
       where a.role = p_role
         and a.mobile = v_mobile
         and a.auth_user_id = auth.uid()
     ) then
    return false;
  end if;

  insert into public.app_user_states (role, mobile, payload)
  values (p_role, v_mobile, p_payload)
  on conflict (role, mobile)
  do update set
    payload = excluded.payload,
    updated_at = now();

  return true;
end;
$$;

revoke all on function public.get_app_user_state(text, text) from public, anon, authenticated;
revoke all on function public.set_app_user_state(text, text, jsonb) from public, anon, authenticated;

grant execute on function public.get_app_user_state(text, text) to authenticated;
grant execute on function public.set_app_user_state(text, text, jsonb) to authenticated;

-- Admin-managed app settings. The only current key is `commerce`: Job Seeker
-- Starter/Pro names, prices, validity days, daily limits, benefits and the
-- payment receiving source (receiver, UPI ID/QR, payment link, bank details
-- and checkout instructions). Reads are public because these values are shown
-- at checkout; writes use the linked Supabase Auth Admin RPC defined near
-- the end of this schema.
create table if not exists public.app_settings (
  setting_key text primary key check (setting_key in ('commerce')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on table public.app_settings from public, anon, authenticated;

create or replace function public.get_app_setting(p_setting_key text)
returns table (
  payload jsonb,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select s.payload, s.updated_at
  from public.app_settings s
  where s.setting_key = lower(trim(coalesce(p_setting_key, '')))
    and s.setting_key in ('commerce');
$$;

drop function if exists public.set_app_setting_admin(text, text, text, jsonb);

revoke all on function public.get_app_setting(text) from public, anon, authenticated;

grant execute on function public.get_app_setting(text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Supabase Auth-only identities (applied live as migration
-- `supabase_auth_profiles_and_admin_link`).
--
-- Authentication/session authority is Supabase Auth (`auth.users`) for Job
-- Seekers, Recruiters and Admin. `public.app_accounts` is now profile/app
-- data linked by `auth_user_id`. Pre-Auth rows are recognized by a null
-- `auth_user_id` and linked when their owner creates a Supabase Auth
-- account once with the same registered email/mobile.
-- `public.app_admins` is an Admin allowlist row linked to the Admin Auth
-- user. Create that Auth user once in Supabase Dashboard -> Authentication
-- -> Users -> Add user for the registered Admin email; the app links it on
-- first successful Admin Auth login.
-- ---------------------------------------------------------------------------

alter table public.app_accounts
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;

create index if not exists app_accounts_auth_user_idx
  on public.app_accounts (auth_user_id);

create unique index if not exists app_accounts_auth_role_uidx
  on public.app_accounts (auth_user_id, role)
  where auth_user_id is not null;

alter table public.app_admins
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;

alter table public.app_accounts
  drop column if exists password_hash;

alter table public.app_admins
  drop column if exists password_hash;

-- Auth profile RPCs no longer return a password-state field, and the unused
-- resolve RPC is removed. Drop older definitions before recreating the RPCs
-- that the current client calls.
drop function if exists public.resolve_auth_login_profile(text, text);
drop function if exists public.list_auth_profiles_for_current_user();
drop function if exists public.upsert_auth_profile(text, text, text, text);
drop function if exists public.update_auth_profile_name(text, text);
drop function if exists public.update_auth_seeker_profile(jsonb);
drop function if exists public.admin_list_accounts_auth();

create or replace function public.normalize_app_mobile(p_mobile text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when length(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g')) = 12
      and left(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 2) = '91'
    then right(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 10)
    when length(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g')) = 11
      and left(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 1) = '0'
    then right(regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g'), 10)
    else regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g')
  end;
$$;

create or replace function public.current_auth_email()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(
    (select u.email from auth.users u where u.id = auth.uid()),
    auth.jwt() ->> 'email',
    ''
  ));
$$;

drop function if exists public.find_app_accounts_by_mobile(text);
create function public.find_app_accounts_by_mobile(p_mobile text)
returns table (
  role text,
  name text,
  mobile text,
  email text,
  auth_user_id uuid,
  auth_linked boolean,
  profile jsonb,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  -- Pre-login mobile -> Auth-email resolution needs role/mobile/email and
  -- whether Auth is linked. Name/profile/Auth UUID are returned only when
  -- the caller already owns this exact profile.
  select a.role,
    case when a.auth_user_id = auth.uid() then a.name else '' end,
    a.mobile, a.email,
    case when a.auth_user_id = auth.uid() then a.auth_user_id else null end,
    (a.auth_user_id is not null) as auth_linked,
    case when a.auth_user_id = auth.uid() then a.profile else '{}'::jsonb end,
    a.created_at
  from public.app_accounts a
  where a.mobile = public.normalize_app_mobile(p_mobile)
  order by a.created_at asc;
$$;

drop function if exists public.find_app_accounts_by_identifier(text);
create function public.find_app_accounts_by_identifier(p_identifier text)
returns table (
  role text,
  name text,
  mobile text,
  email text,
  auth_user_id uuid,
  auth_linked boolean,
  profile jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_identifier text := trim(coalesce(p_identifier, ''));
begin
  if position('@' in v_identifier) > 0 then
    return query
    select a.role,
      case when a.auth_user_id = auth.uid() then a.name else '' end,
      a.mobile, a.email,
      case when a.auth_user_id = auth.uid() then a.auth_user_id else null end,
      (a.auth_user_id is not null) as auth_linked,
      case when a.auth_user_id = auth.uid() then a.profile else '{}'::jsonb end,
      a.created_at
    from public.app_accounts a
    where lower(a.email) = lower(v_identifier)
    order by a.created_at asc;
    return;
  end if;

  return query
  select a.role,
    case when a.auth_user_id = auth.uid() then a.name else '' end,
    a.mobile, a.email,
    case when a.auth_user_id = auth.uid() then a.auth_user_id else null end,
    (a.auth_user_id is not null) as auth_linked,
    case when a.auth_user_id = auth.uid() then a.profile else '{}'::jsonb end,
    a.created_at
  from public.app_accounts a
  where a.mobile = public.normalize_app_mobile(v_identifier)
  order by a.created_at asc;
end;
$$;

create or replace function public.list_auth_profiles_for_current_user()
returns table (
  role text,
  name text,
  mobile text,
  email text,
  auth_user_id uuid,
  auth_linked boolean,
  profile jsonb,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select a.role, a.name, a.mobile, a.email,
    a.auth_user_id, true as auth_linked, a.profile, a.created_at
  from public.app_accounts a
  where auth.uid() is not null and a.auth_user_id = auth.uid()
  order by a.created_at asc;
$$;

create or replace function public.upsert_auth_profile(
  p_role text,
  p_name text,
  p_mobile text,
  p_email text
)
returns table (
  role text,
  name text,
  mobile text,
  email text,
  auth_user_id uuid,
  auth_linked boolean,
  profile jsonb,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_auth_email text := public.current_auth_email();
  v_role text := lower(trim(coalesce(p_role, '')));
  v_name text := trim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g'));
  v_mobile text := public.normalize_app_mobile(p_mobile);
  v_email text := lower(trim(coalesce(p_email, '')));
  v_existing public.app_accounts%rowtype;
begin
  if v_uid is null then
    raise exception 'Please login again to save your account profile.' using errcode = '28000';
  end if;
  if v_role not in ('seeker', 'recruiter') then
    raise exception 'Please select Job Seeker or Recruiter account type.' using errcode = '23514';
  end if;
  if char_length(v_name) < 3 then
    raise exception 'Enter your full name (minimum 3 letters).' using errcode = '23514';
  end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a correct 10-digit Indian mobile number.' using errcode = '23514';
  end if;
  if not public.is_valid_app_email(v_email) then
    raise exception 'Please enter a correct email ID. Gmail IDs must end with @gmail.com.' using errcode = '23514';
  end if;
  if v_auth_email = '' or v_auth_email <> v_email then
    raise exception 'Email ID must match your Supabase Auth login email.' using errcode = '23514';
  end if;
  if v_role = 'seeker' and exists (
    select 1 from public.app_accounts blocker
    where blocker.role = 'recruiter' and blocker.mobile = v_mobile
  ) then
    raise exception 'This mobile is registered as a Recruiter account. Job Seeker registration is blocked until that Recruiter account is deleted.' using errcode = '23505';
  end if;

  select * into v_existing
  from public.app_accounts acct
  where acct.auth_user_id = v_uid and acct.role = v_role
  limit 1;

  if found then
    if exists (
      select 1 from public.app_accounts other_account
      where other_account.id <> v_existing.id and other_account.role = v_role and other_account.mobile = v_mobile
    ) then
      raise exception 'This mobile number is already registered for this account type.' using errcode = '23505';
    end if;
    if exists (
      select 1 from public.app_accounts other_account
      where other_account.id <> v_existing.id and other_account.role = v_role and lower(other_account.email) = v_email
    ) then
      raise exception 'This email ID is already registered with another mobile number for this account type.' using errcode = '23505';
    end if;
    if v_existing.mobile <> v_mobile and exists (
      select 1 from public.app_user_states state_row
      where state_row.role = v_role and state_row.mobile = v_existing.mobile
    ) then
      raise exception 'This mobile number cannot be changed here because saved account activity is linked to it. Please contact support.' using errcode = '23514';
    end if;

    update public.app_accounts acct
    set name = v_name,
        mobile = v_mobile,
        email = v_email,
        updated_at = now()
    where acct.id = v_existing.id
    returning * into v_existing;

    return query
    select a.role, a.name, a.mobile, a.email, a.auth_user_id, true, a.profile, a.created_at
    from public.app_accounts a where a.id = v_existing.id;
    return;
  end if;

  select * into v_existing
  from public.app_accounts acct
  where acct.role = v_role and acct.mobile = v_mobile
  limit 1;

  if found then
    if v_existing.auth_user_id is null and lower(v_existing.email) = v_email then
      update public.app_accounts acct
      set auth_user_id = v_uid,
          name = v_name,
          email = v_email,
          updated_at = now()
      where acct.id = v_existing.id
      returning * into v_existing;

      return query
      select a.role, a.name, a.mobile, a.email, a.auth_user_id, true, a.profile, a.created_at
      from public.app_accounts a where a.id = v_existing.id;
      return;
    end if;
    if lower(v_existing.email) <> v_email then
      raise exception 'This mobile number is already registered with another email ID for this account type.' using errcode = '23505';
    end if;
    raise exception 'This mobile number is already registered for this account type.' using errcode = '23505';
  end if;

  if exists (
    select 1 from public.app_accounts email_owner
    where email_owner.role = v_role and lower(email_owner.email) = v_email
  ) then
    raise exception 'This email ID is already registered with another mobile number for this account type.' using errcode = '23505';
  end if;

  insert into public.app_accounts (role, name, mobile, email, auth_user_id)
  values (v_role, v_name, v_mobile, v_email, v_uid)
  returning * into v_existing;

  return query
  select a.role, a.name, a.mobile, a.email, a.auth_user_id, true, a.profile, a.created_at
  from public.app_accounts a where a.id = v_existing.id;
end;
$$;

create or replace function public.update_auth_profile_name(
  p_role text,
  p_name text
)
returns table (
  role text,
  name text,
  mobile text,
  email text,
  auth_user_id uuid,
  auth_linked boolean,
  profile jsonb,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g'));
begin
  if auth.uid() is null then
    raise exception 'Please login again to update your account.' using errcode = '28000';
  end if;
  if char_length(v_name) < 3 then
    raise exception 'Enter your full name (minimum 3 letters).' using errcode = '23514';
  end if;
  return query
  update public.app_accounts a
  set name = v_name, updated_at = now()
  where a.role = lower(trim(coalesce(p_role, ''))) and a.auth_user_id = auth.uid()
  returning a.role, a.name, a.mobile, a.email, a.auth_user_id, true, a.profile, a.created_at;
end;
$$;

create or replace function public.update_auth_seeker_profile(p_profile jsonb)
returns table (
  role text,
  name text,
  mobile text,
  email text,
  auth_user_id uuid,
  auth_linked boolean,
  profile jsonb,
  created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  update public.app_accounts a
  set profile = coalesce(p_profile, '{}'::jsonb), updated_at = now()
  where a.role = 'seeker' and auth.uid() is not null and a.auth_user_id = auth.uid()
  returning a.role, a.name, a.mobile, a.email, a.auth_user_id, true, a.profile, a.created_at;
$$;

create or replace function public.delete_auth_profile(p_role text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  if auth.uid() is null then
    return false;
  end if;
  delete from public.app_accounts a
  where a.role = lower(trim(coalesce(p_role, ''))) and a.auth_user_id = auth.uid();
  get diagnostics deleted_count = row_count;
  return deleted_count > 0;
end;
$$;

create or replace function public.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.app_admins a
    where a.auth_user_id = auth.uid()
       or (a.auth_user_id is null and lower(a.email) = public.current_auth_email())
  );
$$;

create or replace function public.link_current_admin_auth_user()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := public.current_auth_email();
  v_admin public.app_admins%rowtype;
begin
  if v_uid is null or v_email = '' then
    return false;
  end if;

  select * into v_admin from public.app_admins a where a.auth_user_id = v_uid limit 1;
  if found then
    update public.app_admins set last_login_at = now() where id = v_admin.id;
    return true;
  end if;

  select * into v_admin from public.app_admins a where lower(a.email) = v_email limit 1;
  if not found then
    return false;
  end if;
  if v_admin.auth_user_id is not null and v_admin.auth_user_id <> v_uid then
    return false;
  end if;

  update public.app_admins
  set auth_user_id = v_uid, last_login_at = now()
  where id = v_admin.id;
  return true;
end;
$$;

create or replace function public.get_admin_auth_email(p_identifier text)
returns table (email text, auth_linked boolean)
language sql
stable
security definer
set search_path = public
as $$
  select a.email, (a.auth_user_id is not null) as auth_linked
  from public.app_admins a
  where lower(a.admin_id) = lower(trim(coalesce(p_identifier, '')))
     or lower(a.email) = lower(trim(coalesce(p_identifier, '')))
     or (lower(trim(coalesce(p_identifier, ''))) = 'admin' and a.admin_id = 'divakar')
  limit 1;
$$;

drop function if exists public.admin_list_accounts();

create or replace function public.admin_list_accounts_auth()
returns table (
  role text,
  name text,
  mobile text,
  email text,
  auth_user_id uuid,
  auth_linked boolean,
  profile jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_current_user_admin() then
    return;
  end if;
  return query
  select a.role, a.name, a.mobile, a.email,
    a.auth_user_id,
    (a.auth_user_id is not null) as auth_linked,
    a.profile, a.created_at
  from public.app_accounts a
  order by a.created_at desc;
end;
$$;

create or replace function public.admin_list_purchases_auth()
returns table (
  id text,
  role text,
  name text,
  mobile text,
  email text,
  plan text,
  amount_inr numeric,
  method text,
  status text,
  transaction_id text,
  purchased_at timestamptz,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_current_user_admin() then
    return;
  end if;
  return query
  select p.id::text, p.role, p.name, p.mobile, p.email, p.plan, p.amount_inr, p.method, p.status, p.transaction_id, p.purchased_at, p.expires_at
  from public.app_purchases p
  order by p.purchased_at desc;
end;
$$;


create or replace function public.admin_update_app_purchase_status_auth(
  p_purchase_id text,
  p_transaction_id text,
  p_status text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id text := trim(coalesce(p_purchase_id, ''));
  v_transaction_id text := public.normalize_app_payment_reference(p_transaction_id);
  v_status text := lower(trim(coalesce(p_status, '')));
  updated_count integer;
begin
  if not public.is_current_user_admin() or v_status not in ('paid', 'pending', 'failed') then
    return false;
  end if;

  with target as (
    select p.id
    from public.app_purchases p
    where p.method not ilike 'Google Play%'
      and not exists (
        select 1
        from public.app_google_play_purchases gp
        where gp.app_purchase_id = p.id
      )
      and (
        p.id::text = v_purchase_id
        or (v_transaction_id <> '' and public.normalize_app_payment_reference(p.transaction_id) = v_transaction_id)
      )
    order by case when p.id::text = v_purchase_id then 0 else 1 end, p.purchased_at desc
    limit 1
  )
  update public.app_purchases p
  set status = v_status
  from target
  where p.id = target.id;

  get diagnostics updated_count = row_count;
  return updated_count > 0;
end;
$$;

create or replace function public.admin_delete_app_account_auth(p_role text, p_mobile text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  deleted_count integer;
  doomed_uids uuid[] := array[]::uuid[];
  doomed_emails text[] := array[]::text[];
  kill_uids uuid[] := array[]::uuid[];
begin
  if not public.is_current_user_admin() then
    return false;
  end if;

  select coalesce(array_agg(distinct a.auth_user_id) filter (where a.auth_user_id is not null), array[]::uuid[]),
         coalesce(array_agg(distinct lower(a.email)) filter (where a.email is not null and a.email <> ''), array[]::text[])
  into doomed_uids, doomed_emails
  from public.app_accounts a
  where a.role = lower(trim(coalesce(p_role, '')))
    and a.mobile = public.normalize_app_mobile(p_mobile);

  delete from public.app_accounts a
  where a.role = lower(trim(coalesce(p_role, '')))
    and a.mobile = public.normalize_app_mobile(p_mobile);
  get diagnostics deleted_count = row_count;

  if deleted_count > 0 then
    -- Remove the matching Auth users (by linked uid OR by email), but never
    -- the admin allowlist accounts or the caller's own account.
    select coalesce(array_agg(distinct u.id), array[]::uuid[]) into kill_uids
    from auth.users u
    where (
      u.id = any(doomed_uids)
      or (doomed_emails <> array[]::text[] and lower(coalesce(u.email, '')) = any(doomed_emails))
    )
    and not exists (select 1 from public.app_admins am where am.auth_user_id = u.id or lower(am.email) = lower(coalesce(u.email, '')))
    and u.id <> coalesce(auth.uid(), gen_random_uuid());

    if kill_uids <> array[]::uuid[] then
      delete from auth.users au where au.id = any(kill_uids);
    end if;
  end if;

  return deleted_count > 0;
end;
$function$;

-- Pre-flight registration check: the app asks this BEFORE creating an Auth
-- user, so a duplicate email/mobile produces a clear message instead of a
-- confusing server error (and never leaves a half-created account behind).
create or replace function public.check_registration_availability(p_mobile text, p_email text, p_role text)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_mobile text := public.normalize_app_mobile(p_mobile);
  v_email text := lower(trim(coalesce(p_email, '')));
  v_role text := lower(trim(coalesce(p_role, 'seeker')));
  v_auth_email boolean := false;
  v_app_email boolean := false;
  v_mobile_same_role boolean := false;
begin
  if v_role not in ('seeker', 'recruiter') then
    v_role := 'seeker';
  end if;

  if not public.is_valid_app_email(v_email) then
    return jsonb_build_object('ok', false, 'reason', 'email_invalid',
      'message', 'Please enter a correct email ID. Gmail IDs must be valid and end with @gmail.com.');
  end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then
    return jsonb_build_object('ok', false, 'reason', 'mobile_invalid',
      'message', 'Enter a correct 10-digit Indian mobile number (starting 6-9).');
  end if;

  select exists (select 1 from auth.users u where lower(coalesce(u.email, '')) = v_email),
         exists (select 1 from public.app_accounts a where lower(a.email) = v_email),
         exists (select 1 from public.app_accounts a where a.role = v_role and a.mobile = v_mobile)
  into v_auth_email, v_app_email, v_mobile_same_role;

  if v_auth_email or v_app_email then
    return jsonb_build_object('ok', false, 'reason', 'email_registered',
      'message', 'This email already has an account. Please Sign In instead (use Forgot password if needed).');
  end if;

  if v_role = 'seeker' and exists (
    select 1 from public.app_accounts a where a.role = 'recruiter' and a.mobile = v_mobile
  ) then
    return jsonb_build_object('ok', false, 'reason', 'mobile_is_recruiter',
      'message', 'This mobile number is already registered as a Recruiter account. Job Seeker registration with the same number is not allowed.');
  end if;

  if v_mobile_same_role then
    return jsonb_build_object('ok', false, 'reason', 'mobile_registered',
      'message', 'This mobile number is already registered for the selected account type. Please Sign In instead.');
  end if;

  return jsonb_build_object('ok', true, 'reason', 'available', 'message', '');
end;
$function$;

revoke all on function public.check_registration_availability(text, text, text) from public;
grant execute on function public.check_registration_availability(text, text, text) to anon, authenticated;

create or replace function public.set_app_setting_admin_auth(
  p_setting_key text,
  p_payload jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_setting_key text := lower(trim(coalesce(p_setting_key, '')));
begin
  if not public.is_current_user_admin() then
    return false;
  end if;
  if v_setting_key not in ('commerce')
     or p_payload is null
     or jsonb_typeof(p_payload) <> 'object'
     or octet_length(p_payload::text) > 1048576 then
    return false;
  end if;
  insert into public.app_settings (setting_key, payload)
  values (v_setting_key, p_payload)
  on conflict (setting_key)
  do update set payload = excluded.payload, updated_at = now();
  return true;
end;
$$;

revoke all on function public.normalize_app_mobile(text) from public, anon, authenticated;
revoke all on function public.current_auth_email() from public, anon, authenticated;
revoke all on function public.find_app_accounts_by_mobile(text) from public, anon, authenticated;
revoke all on function public.find_app_accounts_by_identifier(text) from public, anon, authenticated;
revoke all on function public.list_auth_profiles_for_current_user() from public, anon, authenticated;
revoke all on function public.upsert_auth_profile(text, text, text, text) from public, anon, authenticated;
revoke all on function public.update_auth_profile_name(text, text) from public, anon, authenticated;
revoke all on function public.update_auth_seeker_profile(jsonb) from public, anon, authenticated;
revoke all on function public.delete_auth_profile(text) from public, anon, authenticated;
revoke all on function public.is_current_user_admin() from public, anon, authenticated;
revoke all on function public.link_current_admin_auth_user() from public, anon, authenticated;
revoke all on function public.get_admin_auth_email(text) from public, anon, authenticated;
revoke all on function public.admin_list_accounts_auth() from public, anon, authenticated;
revoke all on function public.admin_list_purchases_auth() from public, anon, authenticated;
revoke all on function public.admin_update_app_purchase_status_auth(text, text, text) from public, anon, authenticated;
revoke all on function public.admin_delete_app_account_auth(text, text) from public, anon, authenticated;
revoke all on function public.set_app_setting_admin_auth(text, jsonb) from public, anon, authenticated;

-- normalize_app_mobile, current_auth_email, is_valid_app_email,
-- is_current_user_admin and the payment-reference helpers are internal helpers called by the SECURITY DEFINER
-- RPCs above; the browser has no direct execute grant for them. The two
-- pre-login resolvers remain anon-callable only to map mobile/email to the
-- registered Supabase Auth email/role blockers, with non-owner rows minimized
-- (no name, no profile JSON, no Auth UUID returned before login).
grant execute on function public.find_app_accounts_by_mobile(text) to anon, authenticated;
grant execute on function public.find_app_accounts_by_identifier(text) to anon, authenticated;
grant execute on function public.list_auth_profiles_for_current_user() to authenticated;
grant execute on function public.upsert_auth_profile(text, text, text, text) to authenticated;
grant execute on function public.update_auth_profile_name(text, text) to authenticated;
grant execute on function public.update_auth_seeker_profile(jsonb) to authenticated;
grant execute on function public.delete_auth_profile(text) to authenticated;
grant execute on function public.link_current_admin_auth_user() to authenticated;
grant execute on function public.get_admin_auth_email(text) to anon, authenticated;
grant execute on function public.admin_list_accounts_auth() to authenticated;
grant execute on function public.admin_list_purchases_auth() to authenticated;
grant execute on function public.admin_update_app_purchase_status_auth(text, text, text) to authenticated;
grant execute on function public.admin_delete_app_account_auth(text, text) to authenticated;
grant execute on function public.set_app_setting_admin_auth(text, jsonb) to authenticated;

-- Supabase projects may include the platform's rls_auto_enable event-trigger
-- helper. It is not an app RPC, so remove browser execute access if present.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

-- Legacy custom-password RPC definitions and browser grants are intentionally
-- absent from this schema. The drop statements above remove them from
-- existing installations when this Auth-only schema is applied.

-- IMPORTANT SECURITY NOTE:
-- Supabase Auth is now the login/session authority for Job Seekers,
-- Recruiters and Admin. Direct table access remains revoked and RLS remains
-- enabled. Collection-sync reads/deletes, purchases, per-account user state
-- and candidate profiles derive ownership from auth.uid(): live jobs require
-- sign-in, pending vacancies are Admin-only, and support tickets/deletion
-- requests are visible only to Admin or the linked owner. The only anonymous
-- app-data write is creating one new open support ticket. The pre-login
-- find RPCs remain anon-callable only so login can resolve a registered
-- mobile to its Auth email and show role blockers; non-owner responses omit
-- name/profile/Auth UUID, and the endpoint still needs rate limiting/abuse
-- monitoring before a large launch. Purchase recording derives price,
-- validity and expiry from Admin commerce settings and validates/normalizes
-- the payment reference server-side; manual UPI/bank references are still
-- not independently bank-verified. Admin can mark a bad reference failed or
-- restore/confirm a checked payment through the Admin-only status RPC.
-- Google Play purchase tokens live only in the private service-role ledger;
-- browser/Admin purchase RPCs expose Google order IDs only, and the manual
-- Admin status RPC refuses to override Google-verified purchase rows.

-- =============================================================================
-- 8. Mobile job applications (Expo app) — one row per mobile + job + channel
-- =============================================================================
-- A seeker may apply to the same vacancy through BOTH WhatsApp and Email;
-- channels are tracked separately with the first application date each.
-- Job data lives in app_sync_records (collection_key='jobs'), so the list
-- RPC joins the payload for title/company/hq. Only the linked owner reads
-- their own rows; writes go through record_app_application (auth-checked).

create table if not exists public.app_job_applications (
  id uuid primary key default gen_random_uuid(),
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  job_id text not null check (char_length(job_id) between 1 and 160),
  channel text not null check (channel in ('whatsapp', 'email')),
  applied_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (mobile, job_id, channel)
);

create index if not exists app_job_applications_mobile_idx
  on public.app_job_applications (mobile, applied_at desc);
create index if not exists app_job_applications_job_idx
  on public.app_job_applications (job_id);

alter table public.app_job_applications enable row level security;
revoke all on table public.app_job_applications from public, anon, authenticated;

create or replace function public.record_app_application(p_job_id text, p_channel text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mobile text;
begin
  if p_channel not in ('whatsapp', 'email')
     or p_job_id is null
     or char_length(trim(p_job_id)) not between 1 and 160
     or auth.uid() is null then
    return false;
  end if;

  select a.mobile into v_mobile
  from public.app_accounts a
  where a.role = 'seeker'
    and a.auth_user_id = auth.uid()
  limit 1;
  if v_mobile is null then
    return false;
  end if;

  -- The vacancy must exist (live jobs collection).
  if not exists (
    select 1 from public.app_sync_records r
    where r.collection_key = 'jobs' and r.record_id = trim(p_job_id)
  ) then
    return false;
  end if;

  -- Keep the FIRST application date per channel (re-sends do not reset it).
  insert into public.app_job_applications (mobile, job_id, channel)
  values (v_mobile, trim(p_job_id), p_channel)
  on conflict (mobile, job_id, channel) do nothing;

  return true;
end;
$$;

create or replace function public.list_app_applications_for_current_user()
returns table (
  job_id text,
  channel text,
  applied_at timestamptz,
  title text,
  company text,
  hq text
)
language sql
stable
security definer
set search_path = public
as $$
  select r.job_id,
         r.channel,
         r.applied_at,
         coalesce(j.payload #>> '{title}', '') as title,
         coalesce(j.payload #>> '{company}', '') as company,
         coalesce(j.payload #>> '{hq}', '') as hq
  from public.app_job_applications r
  left join public.app_sync_records j
    on j.collection_key = 'jobs' and j.record_id = r.job_id
  where r.mobile = (
    select a.mobile from public.app_accounts a
    where a.role = 'seeker' and a.auth_user_id = auth.uid()
    limit 1
  )
    and auth.uid() is not null
  order by r.applied_at desc;
$$;

revoke all on function public.record_app_application(text, text) from public, anon, authenticated;
revoke all on function public.list_app_applications_for_current_user() from public, anon, authenticated;
grant execute on function public.record_app_application(text, text) to authenticated;
grant execute on function public.list_app_applications_for_current_user() to authenticated;

-- =============================================================================
-- 9. Admin: every mobile application (for dashboards/exports)
-- =============================================================================
create or replace function public.admin_list_app_applications()
returns table (
  mobile text,
  job_id text,
  channel text,
  applied_at timestamptz,
  title text,
  company text
)
language sql
stable
security definer
set search_path = public
as $$
  select r.mobile, r.job_id, r.channel, r.applied_at,
         coalesce(j.payload #>> '{title}', '') as title,
         coalesce(j.payload #>> '{company}', '') as company
  from public.app_job_applications r
  left join public.app_sync_records j
    on j.collection_key = 'jobs' and j.record_id = r.job_id
  where public.is_current_user_admin()
  order by r.applied_at desc;
$$;

revoke all on function public.admin_list_app_applications() from public, anon, authenticated;
grant execute on function public.admin_list_app_applications() to authenticated;
