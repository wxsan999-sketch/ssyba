-- Apply after schema.sql. Existing profiles keep their names. A collision aborts
-- this transaction so the owner can resolve the names before retrying.
begin;

create unique index if not exists profiles_username_signin_key
  on public.profiles (lower(regexp_replace(username, '^[[:space:]]+|[[:space:]]+$', '', 'g')));

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass and conname = 'profiles_username_nonblank'
  ) then
    alter table public.profiles add constraint profiles_username_nonblank
      check (username ~ '[^[:space:]]');
  end if;
end;
$$;

create schema if not exists ssyba_private;
revoke all on schema ssyba_private from public, anon, authenticated;
grant usage on schema ssyba_private to service_role;

create table if not exists ssyba_private.username_signin_limits (
  window_start timestamptz not null,
  subject text not null,
  attempts integer not null,
  primary key (window_start, subject)
);
alter table ssyba_private.username_signin_limits enable row level security;
revoke all on ssyba_private.username_signin_limits from public, anon, authenticated;
grant select, insert, update, delete on ssyba_private.username_signin_limits to service_role;

-- Supabase's service_role bypasses RLS. This function runs with its caller's
-- privileges and never accesses auth.users or exposes an email address.
create or replace function public.ssyba_begin_username_signin(p_username text, p_source text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  normalized text := lower(regexp_replace(p_username, '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  moment timestamptz := clock_timestamp();
  bucket timestamptz := date_bin(interval '10 minutes', moment, timestamptz '2000-01-01 00:00:00+00');
  attempts_used integer;
  account_id uuid;
  retry_seconds integer := greatest(1, ceil(extract(epoch from bucket + interval '10 minutes' - moment))::integer);
begin
  if normalized is null or normalized = '' or octet_length(normalized) > 1024
    or p_source is null or p_source !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid username sign-in arguments' using errcode = '22023';
  end if;

  delete from ssyba_private.username_signin_limits where window_start < bucket;
  insert into ssyba_private.username_signin_limits as limits (window_start, subject, attempts)
    values (bucket, 'source:' || p_source, 1)
    on conflict (window_start, subject) do update set attempts = least(limits.attempts + 1, 46)
    returning attempts into attempts_used;
  if attempts_used <= 45 then
    insert into ssyba_private.username_signin_limits as limits (window_start, subject, attempts)
      values (bucket, 'name:' || md5(normalized), 1)
      on conflict (window_start, subject) do update set attempts = least(limits.attempts + 1, 13)
      returning attempts into attempts_used;
    if attempts_used <= 12 then
      select id into account_id from public.profiles
        where lower(regexp_replace(username, '^[[:space:]]+|[[:space:]]+$', '', 'g')) = normalized;
      return jsonb_build_object('allowed', true, 'user_id', account_id);
    end if;
  end if;
  return jsonb_build_object('allowed', false, 'retry_after', retry_seconds);
end;
$$;

revoke all on function public.ssyba_begin_username_signin(text, text)
  from public, anon, authenticated;
grant execute on function public.ssyba_begin_username_signin(text, text) to service_role;
grant select (id, username) on public.profiles to service_role;

commit;
