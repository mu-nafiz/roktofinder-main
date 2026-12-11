-- =====================================================================
-- EMAIL + SELF-SERVICE PASSWORD RESET MIGRATION
-- Run this once in the Supabase SQL Editor.
--   1. Adds private `email` column on `public.donors` (unique, case-insensitive)
--      NOTE: `donors_public` view does NOT expose `email`.
--   2. Updates `register_donor` to accept `_email`
--   3. Updates `donor_login` to accept either phone number or email
--   4. Adds `donor_password_reset_tokens` table + secure RPCs:
--      - create_password_reset_token (service_role only, used by /api/forgot-password)
--      - verify_password_reset_token (anon/authenticated, validates token)
--      - complete_password_reset (anon/authenticated, resets password & logs in)
--      - update_donor_email (anon/authenticated, token-authenticated for existing donors)
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- 1. Add email column to donors (not exposed in donors_public)
alter table public.donors
  add column if not exists email text;

create unique index if not exists donors_email_unique_idx
  on public.donors (lower(email))
  where email is not null;

-- 2. Update register_donor to accept _email
drop function if exists public.register_donor(
  text, text, text, text, text, text, date, bool, numeric, numeric
);

create or replace function public.register_donor(
  _name               text,
  _phone              text,
  _password           text,
  _blood_group        text,
  _address            text,
  _area               text default null,
  _last_donation_date date default null,
  _is_available       bool default true,
  _latitude           numeric default null,
  _longitude          numeric default null,
  _email              text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  new_id     uuid;
  hashed     text;
  final_lat  numeric;
  final_lng  numeric;
  clean_mail text;
begin
  hashed := extensions.crypt(_password, extensions.gen_salt('bf'));
  clean_mail := nullif(lower(trim(_email)), '');

  final_lat := _latitude;
  final_lng := _longitude;
  if final_lat is null or final_lng is null then
    select a.center_lat, a.center_lng into final_lat, final_lng
    from public.areas a
    where a.name_bn = _area
    limit 1;
  end if;

  insert into public.donors (
    name, phone, email, password_hash, blood_group, address, area,
    last_donation_date, is_available, latitude, longitude, last_active
  ) values (
    _name, _phone, clean_mail, hashed, _blood_group::text, _address, _area,
    _last_donation_date, _is_available, final_lat, final_lng, now()
  )
  returning id into new_id;

  return new_id;
end;
$$;

grant execute on function public.register_donor(
  text, text, text, text, text, text, date, bool, numeric, numeric, text
) to anon, authenticated;

-- 3. Update donor_login to allow login via either phone or email
create or replace function public.donor_login(
  _phone    text,
  _password text
)
returns table (
  id                 uuid,
  name               text,
  phone              text,
  blood_group        text,
  address            text,
  area               text,
  last_donation_date date,
  donation_count     integer,
  is_available       boolean,
  phone_visible      boolean,
  last_active        timestamptz,
  created_at         timestamptz,
  session_token      text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  d_id       uuid;
  tok        text;
  ident      text;
begin
  ident := trim(_phone);

  select d.id into d_id
  from public.donors d
  where (
    d.phone = ident
    or (d.email is not null and lower(d.email) = lower(ident))
  )
    and d.password_hash is not null
    and d.password_hash = extensions.crypt(_password, d.password_hash)
  limit 1;

  if d_id is null then
    return;
  end if;

  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.donor_sessions (token, donor_id) values (tok, d_id);

  update public.donors d set last_active = now() where d.id = d_id;

  delete from public.donor_sessions s where s.expires_at < now();

  return query
  select d.id, d.name, d.phone, d.blood_group, d.address, d.area,
         d.last_donation_date, d.donation_count, d.is_available,
         coalesce(d.phone_visible, true), d.last_active, d.created_at, tok
  from public.donors d
  where d.id = d_id;
end;
$$;

grant execute on function public.donor_login(text, text) to anon, authenticated;

-- 4. Password reset tokens table (no direct browser access)
create table if not exists public.donor_password_reset_tokens (
  token      text primary key,
  donor_id   uuid not null references public.donors(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  used_at    timestamptz
);

alter table public.donor_password_reset_tokens enable row level security;
revoke all on public.donor_password_reset_tokens from anon, authenticated;

create index if not exists donor_reset_tokens_donor_idx
  on public.donor_password_reset_tokens (donor_id);

-- 5. Server-only RPC: create a 30-minute one-time reset token for a donor email
create or replace function public.create_password_reset_token(
  _email text
)
returns table (
  token       text,
  donor_name  text,
  donor_email text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  d_id        uuid;
  d_name      text;
  d_email     text;
  tok         text;
  clean_mail  text;
begin
  clean_mail := lower(trim(_email));
  if clean_mail is null or clean_mail = '' then
    return;
  end if;

  select d.id, d.name, d.email
  into d_id, d_name, d_email
  from public.donors d
  where d.email is not null
    and lower(d.email) = clean_mail
    and d.archived_at is null
  limit 1;

  if d_id is null then
    return;
  end if;

  -- Clean up old expired tokens and invalidate any active unused tokens for this donor
  delete from public.donor_password_reset_tokens t
  where t.expires_at < now() - interval '1 day';

  update public.donor_password_reset_tokens t
  set used_at = now()
  where t.donor_id = d_id
    and t.used_at is null;

  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.donor_password_reset_tokens (token, donor_id)
  values (tok, d_id);

  return query select tok, d_name, d_email;
end;
$$;

revoke all on function public.create_password_reset_token(text) from public, anon, authenticated;
grant execute on function public.create_password_reset_token(text) to service_role;

-- 6. Public RPC: verify whether a reset token is valid (without exposing email/phone)
create or replace function public.verify_password_reset_token(
  _token text
)
returns table (
  valid      boolean,
  donor_name text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  d_name text;
begin
  if _token is null or trim(_token) = '' then
    return query select false, null::text;
    return;
  end if;

  select d.name into d_name
  from public.donor_password_reset_tokens t
  join public.donors d on d.id = t.donor_id
  where t.token = trim(_token)
    and t.used_at is null
    and t.expires_at > now()
    and d.archived_at is null
  limit 1;

  if d_name is null then
    return query select false, null::text;
  else
    return query select true, d_name;
  end if;
end;
$$;

grant execute on function public.verify_password_reset_token(text) to anon, authenticated;

-- 7. Public RPC: complete password reset and issue a fresh donor session
create or replace function public.complete_password_reset(
  _token        text,
  _new_password text
)
returns table (
  id                 uuid,
  name               text,
  phone              text,
  blood_group        text,
  address            text,
  area               text,
  last_donation_date date,
  donation_count     integer,
  is_available       boolean,
  phone_visible      boolean,
  last_active        timestamptz,
  created_at         timestamptz,
  session_token      text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  d_id        uuid;
  tok         text;
  new_hashed  text;
begin
  if _token is null or trim(_token) = '' then
    raise exception 'invalid_or_expired_token';
  end if;

  if _new_password is null or length(_new_password) < 6 then
    raise exception 'password_too_short';
  end if;

  select t.donor_id into d_id
  from public.donor_password_reset_tokens t
  join public.donors d on d.id = t.donor_id
  where t.token = trim(_token)
    and t.used_at is null
    and t.expires_at > now()
    and d.archived_at is null
  limit 1;

  if d_id is null then
    raise exception 'invalid_or_expired_token';
  end if;

  new_hashed := extensions.crypt(_new_password, extensions.gen_salt('bf'));

  update public.donors d
  set password_hash = new_hashed,
      last_active   = now()
  where d.id = d_id;

  -- Mark token as used and invalidate existing sessions for safety
  update public.donor_password_reset_tokens t
  set used_at = now()
  where t.token = trim(_token);

  delete from public.donor_sessions s where s.donor_id = d_id;

  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.donor_sessions (token, donor_id) values (tok, d_id);

  return query
  select d.id, d.name, d.phone, d.blood_group, d.address, d.area,
         d.last_donation_date, d.donation_count, d.is_available,
         coalesce(d.phone_visible, true), d.last_active, d.created_at, tok
  from public.donors d
  where d.id = d_id;
end;
$$;

grant execute on function public.complete_password_reset(text, text) to anon, authenticated;

-- 8. Token-authenticated RPC: allow existing donors to add/update their recovery email
create or replace function public.update_donor_email(
  _token text,
  _email text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  d_id       uuid;
  clean_mail text;
begin
  d_id := public.donor_id_for_token(_token);
  if d_id is null then
    raise exception 'invalid_session';
  end if;

  clean_mail := lower(trim(_email));
  if clean_mail is null or clean_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email';
  end if;

  update public.donors d
  set email = clean_mail
  where d.id = d_id;

  return true;
end;
$$;

grant execute on function public.update_donor_email(text, text) to anon, authenticated;
