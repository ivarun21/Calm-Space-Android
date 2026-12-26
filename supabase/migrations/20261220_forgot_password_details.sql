-- Forgot Password details check (20 Dec 2026, Varun approved).
-- The app may send a Supabase reset email only after this returns
-- true: email + registration number + date of birth + phone number
-- must all match the same profile. Returns one boolean only, so a
-- wrong detail reveals nothing about which field failed or whether
-- the account exists. Rate limit: 5 checks per hour per
-- registration number. Supabase sends the reset email itself
-- (free, built in); the link opens the app reset screen.

begin;

create table if not exists public.password_reset_attempts (
  id bigint generated always as identity primary key,
  registration_number numeric not null,
  attempted_at timestamptz not null default now()
);
create index if not exists password_reset_attempts_reg_time_idx
  on public.password_reset_attempts (registration_number, attempted_at desc);
alter table public.password_reset_attempts enable row level security;
revoke all on table public.password_reset_attempts
  from public, anon, authenticated;

create or replace function public.verify_password_reset_details(
  p_email text,
  p_registration_number numeric,
  p_date_of_birth date,
  p_phone_number text
) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_recent integer;
  v_phone text := right(regexp_replace(coalesce(p_phone_number, ''), '\D', '', 'g'), 10);
begin
  if p_email is null or p_registration_number is null
     or p_date_of_birth is null or length(v_phone) <> 10 then
    return false;
  end if;

  delete from public.password_reset_attempts
   where attempted_at < now() - interval '1 day';

  select count(*) into v_recent
    from public.password_reset_attempts
   where registration_number = p_registration_number
     and attempted_at > now() - interval '1 hour';
  if v_recent >= 5 then
    return false;
  end if;

  insert into public.password_reset_attempts (registration_number)
  values (p_registration_number);

  return exists (
    select 1
      from public.profiles p
      left join auth.users u on u.id = p.id
     where p.registration_number = p_registration_number
       and lower(coalesce(u.email, p.email, '')) = lower(trim(p_email))
       and p.date_of_birth::date = p_date_of_birth
       and right(regexp_replace(coalesce(p.phone_number::text, ''), '\D', '', 'g'), 10) = v_phone
  );
end;
$$;
revoke all on function public.verify_password_reset_details(text, numeric, date, text)
  from public;
grant execute on function public.verify_password_reset_details(text, numeric, date, text)
  to anon, authenticated;

commit;
