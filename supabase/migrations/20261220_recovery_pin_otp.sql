-- Recovery PIN + password reset OTP use record (20 Dec 2026).
-- PIN: profiles par hashed PIN + PIN se band key copy. Server PIN
-- check karke hi wrap deta hai, 5 galat koshish / ghanta limit.
-- OTP: Supabase email OTP bhejta hai; use ho chuka OTP dobara na
-- chale iska record yahan rakha jata hai (Supabase OTP khud bhi
-- ek baar ka hota hai, ye dusri parat hai). OTP ki 5 minute
-- validity Supabase Auth settings mein set karni hai.

begin;

create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists recovery_pin_hash text;
alter table public.profiles
  add column if not exists recovery_key_wrap text;

create table if not exists public.recovery_pin_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  attempted_at timestamptz not null default now()
);
create index if not exists recovery_pin_attempts_user_time_idx
  on public.recovery_pin_attempts (user_id, attempted_at desc);
alter table public.recovery_pin_attempts enable row level security;
revoke all on table public.recovery_pin_attempts
  from public, anon, authenticated;

create table if not exists public.password_reset_otp_uses (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  used_at timestamptz not null default now()
);
create index if not exists password_reset_otp_uses_user_time_idx
  on public.password_reset_otp_uses (user_id, used_at desc);
alter table public.password_reset_otp_uses enable row level security;
revoke all on table public.password_reset_otp_uses
  from public, anon, authenticated;

create or replace function public.set_recovery_pin(p_pin text, p_wrap text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or p_pin !~ '^\d{6}$'
     or p_wrap is null or length(p_wrap) < 20 then
    return false;
  end if;
  update public.profiles
     set recovery_pin_hash = crypt(p_pin, gen_salt('bf')),
         recovery_key_wrap = p_wrap
   where id = auth.uid();
  return found;
end;
$$;
revoke all on function public.set_recovery_pin(text, text) from public, anon;
grant execute on function public.set_recovery_pin(text, text) to authenticated;

create or replace function public.has_recovery_pin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and recovery_pin_hash is not null
  );
$$;
revoke all on function public.has_recovery_pin() from public, anon;
grant execute on function public.has_recovery_pin() to authenticated;

create or replace function public.get_recovery_wrap(p_pin text)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_hash text;
  v_wrap text;
  v_recent integer;
begin
  if auth.uid() is null or p_pin !~ '^(\d{6}|\d{4})$' then
    return null;
  end if;
  delete from public.recovery_pin_attempts
   where attempted_at < now() - interval '1 day';
  select count(*) into v_recent
    from public.recovery_pin_attempts
   where user_id = auth.uid()
     and attempted_at > now() - interval '1 hour';
  if v_recent >= 5 then
    return null;
  end if;
  select recovery_pin_hash, recovery_key_wrap into v_hash, v_wrap
    from public.profiles where id = auth.uid();
  if v_hash is null or crypt(p_pin, v_hash) <> v_hash then
    insert into public.recovery_pin_attempts (user_id) values (auth.uid());
    return null;
  end if;
  return v_wrap;
end;
$$;
revoke all on function public.get_recovery_wrap(text) from public, anon;
grant execute on function public.get_recovery_wrap(text) to authenticated;

-- OTP use record: dusri baar 5 minute ke andar wahi flow dobara
-- nahi chalega. App OTP verify ke turant baad ye bulata hai.
create or replace function public.mark_reset_otp_used()
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  if exists (
    select 1 from public.password_reset_otp_uses
     where user_id = auth.uid()
       and used_at > now() - interval '5 minutes'
  ) then
    return false;
  end if;
  insert into public.password_reset_otp_uses (user_id) values (auth.uid());
  return true;
end;
$$;
revoke all on function public.mark_reset_otp_used() from public, anon;
grant execute on function public.mark_reset_otp_used() to authenticated;

commit;
