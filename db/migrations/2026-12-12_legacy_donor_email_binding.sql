-- =====================================================================
-- LEGACY DONOR EMAIL BINDING + SMART FORGOT PASSWORD MIGRATION
-- Run this once in the Supabase SQL Editor (after 2026-12-11 migration).
--   1. Returns `email` in donor_login & complete_password_reset (private to logged-in donor)
--   2. Updates create_password_reset_token to accept phone OR email and detect legacy accounts
--   3. Adds `requested_email` to `password_reset_requests` + public RPC
--   4. Adds admin RPCs to list & approve legacy email binding requests
-- =====================================================================

-- 1. Update donor_login to also return `email` (to the logged-in donor only)
drop function if exists public.donor_login(text, text);

create or replace function public.donor_login(
  _phone    text,
  _password text
)
returns table (
  id                 uuid,
  name               text,
  phone              text,
  email              text,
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
  d_id  uuid;
  tok   text;
  ident text;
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
  select d.id, d.name, d.phone, d.email, d.blood_group, d.address, d.area,
         d.last_donation_date, d.donation_count, d.is_available,
         coalesce(d.phone_visible, true), d.last_active, d.created_at, tok
  from public.donors d
  where d.id = d_id;
end;
$$;

grant execute on function public.donor_login(text, text) to anon, authenticated;

-- 2. Update complete_password_reset to also return `email`
drop function if exists public.complete_password_reset(text, text);

create or replace function public.complete_password_reset(
  _token        text,
  _new_password text
)
returns table (
  id                 uuid,
  name               text,
  phone              text,
  email              text,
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
  new_hashed text;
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

  update public.donor_password_reset_tokens t
  set used_at = now()
  where t.token = trim(_token);

  delete from public.donor_sessions s where s.donor_id = d_id;

  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.donor_sessions (token, donor_id) values (tok, d_id);

  return query
  select d.id, d.name, d.phone, d.email, d.blood_group, d.address, d.area,
         d.last_donation_date, d.donation_count, d.is_available,
         coalesce(d.phone_visible, true), d.last_active, d.created_at, tok
  from public.donors d
  where d.id = d_id;
end;
$$;

grant execute on function public.complete_password_reset(text, text) to anon, authenticated;

-- 3. Server-only RPC: lookup by phone OR email, detect legacy donors without email
drop function if exists public.create_password_reset_token(text);

create or replace function public.create_password_reset_token(
  _email text
)
returns table (
  token         text,
  donor_name    text,
  donor_email   text,
  needs_email   boolean
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  d_id       uuid;
  d_name     text;
  d_email    text;
  tok        text;
  ident      text;
begin
  ident := trim(_email);
  if ident is null or ident = '' then
    return;
  end if;

  select d.id, d.name, d.email
  into d_id, d_name, d_email
  from public.donors d
  where (
    d.phone = ident
    or (d.email is not null and lower(d.email) = lower(ident))
  )
    and d.archived_at is null
  limit 1;

  if d_id is null then
    return;
  end if;

  -- Legacy donor found by phone, but no email on file yet
  if d_email is null or trim(d_email) = '' then
    return query select null::text, d_name, null::text, true;
    return;
  end if;

  delete from public.donor_password_reset_tokens t
  where t.expires_at < now() - interval '1 day';

  update public.donor_password_reset_tokens t
  set used_at = now()
  where t.donor_id = d_id
    and t.used_at is null;

  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.donor_password_reset_tokens (token, donor_id)
  values (tok, d_id);

  return query select tok, d_name, d_email, false;
end;
$$;

revoke all on function public.create_password_reset_token(text) from public, anon, authenticated;
grant execute on function public.create_password_reset_token(text) to service_role;

-- 4. Legacy donor email-binding request support
alter table public.password_reset_requests
  add column if not exists requested_email text;

create or replace function public.request_legacy_email_reset(
  _phone           text,
  _requested_email text,
  _contact_info    text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  exists_donor boolean;
  clean_mail   text;
begin
  clean_mail := lower(trim(_requested_email));
  if clean_mail is null or clean_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email';
  end if;

  select exists(
    select 1 from public.donors d
    where d.phone = trim(_phone)
      and d.archived_at is null
  ) into exists_donor;

  if not exists_donor then
    return false;
  end if;

  insert into public.password_reset_requests (phone, requested_email, contact_info, status)
  values (trim(_phone), clean_mail, nullif(trim(_contact_info), ''), 'pending');

  return true;
end;
$$;

grant execute on function public.request_legacy_email_reset(text, text, text) to anon, authenticated;

-- 5. Admin RPCs for viewing and approving legacy email-binding reset requests
create or replace function public.admin_list_reset_requests()
returns table (
  id              uuid,
  phone           text,
  requested_email text,
  contact_info    text,
  status          text,
  created_at      timestamptz,
  donor_id        uuid,
  donor_name      text,
  blood_group     text,
  area            text,
  current_email   text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_rf_admin(auth.uid()) then
    raise exception 'not_authorized';
  end if;

  return query
  select
    r.id,
    r.phone,
    r.requested_email,
    r.contact_info,
    r.status,
    r.created_at,
    d.id as donor_id,
    d.name as donor_name,
    d.blood_group,
    d.area,
    d.email as current_email
  from public.password_reset_requests r
  left join public.donors d on d.phone = r.phone
  order by
    case when r.status = 'pending' then 0 else 1 end,
    r.created_at desc
  limit 50;
end;
$$;

grant execute on function public.admin_list_reset_requests() to authenticated;

create or replace function public.admin_approve_email_reset(
  _request_id uuid,
  _email      text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  req_phone  text;
  d_id       uuid;
  clean_mail text;
begin
  if not public.is_rf_admin(auth.uid()) then
    raise exception 'not_authorized';
  end if;

  clean_mail := lower(trim(_email));
  if clean_mail is null or clean_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email';
  end if;

  select r.phone into req_phone
  from public.password_reset_requests r
  where r.id = _request_id;

  if req_phone is null then
    raise exception 'request_not_found';
  end if;

  select d.id into d_id
  from public.donors d
  where d.phone = req_phone
    and d.archived_at is null
  limit 1;

  if d_id is null then
    raise exception 'donor_not_found';
  end if;

  update public.donors d
  set email = clean_mail
  where d.id = d_id;

  update public.password_reset_requests r
  set status = 'completed',
      requested_email = clean_mail
  where r.id = _request_id;

  perform public.log_admin_action('legacy_email_bound', d_id, clean_mail);

  return clean_mail;
end;
$$;

grant execute on function public.admin_approve_email_reset(uuid, text) to authenticated;

create or replace function public.admin_dismiss_reset_request(
  _request_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_rf_admin(auth.uid()) then
    raise exception 'not_authorized';
  end if;

  update public.password_reset_requests
  set status = 'dismissed'
  where id = _request_id;

  return found;
end;
$$;

grant execute on function public.admin_dismiss_reset_request(uuid) to authenticated;
