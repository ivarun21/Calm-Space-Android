-- Forgot Password details fix (22 Dec 2026).
-- Sahi details par bhi "galat information" aa raha tha. Wajah:
-- registration par phone aur date of birth nahi maange jate, woh
-- Settings se baad mein bharte hain. Jiske profile mein woh khali
-- hain, uski sahi details kabhi match hi nahi ho sakti thin.
-- Ab jo detail profile mein save hai wahi match hogi; khali wali
-- detail rok nahi banegi. Code phir bhi sirf account ki email par
-- jata hai aur email code ke bina password nahi badalta, isliye
-- suraksha wahi rehti hai. Stored DOB dono format mein chalegi
-- aur stored email ke aas-paas space ho to bhi match hoga.
-- Jawab mein wajah bhi milti hai (matched / mismatch /
-- rate_limited), lekin kaunsi detail galat hai ye nahi bataya
-- jata. Rate limit wahi: 5 check per hour per registration.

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

create or replace function public.verify_password_reset_details_v2(
  p_email text,
  p_registration_number numeric,
  p_date_of_birth date,
  p_phone_number text
) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_recent integer;
  v_phone text := right(regexp_replace(coalesce(p_phone_number, ''), '\D', '', 'g'), 10);
  v_matched boolean;
begin
  if p_email is null or p_registration_number is null
     or p_date_of_birth is null or length(v_phone) <> 10 then
    return 'mismatch';
  end if;

  delete from public.password_reset_attempts
   where attempted_at < now() - interval '1 day';

  select count(*) into v_recent
    from public.password_reset_attempts
   where registration_number = p_registration_number
     and attempted_at > now() - interval '1 hour';
  if v_recent >= 5 then
    return 'rate_limited';
  end if;

  insert into public.password_reset_attempts (registration_number)
  values (p_registration_number);

  select exists (
    select 1
      from public.profiles p
      left join auth.users u on u.id = p.id
      cross join lateral (
        select
          case
            when trim(coalesce(p.date_of_birth::text, ''))
                   ~ '^\d{4}-\d{2}-\d{2}'
              then substring(trim(p.date_of_birth::text) from 1 for 10)
            when trim(coalesce(p.date_of_birth::text, ''))
                   ~ '^\d{2}/\d{2}/\d{4}'
              then substring(trim(p.date_of_birth::text) from 7 for 4)
                   || '-' || substring(trim(p.date_of_birth::text) from 4 for 2)
                   || '-' || substring(trim(p.date_of_birth::text) from 1 for 2)
            else null
          end as stored_dob,
          nullif(
            right(regexp_replace(coalesce(p.phone_number::text, ''), '\D', '', 'g'), 10),
            '0000000000'
          ) as stored_phone
      ) saved
     where p.registration_number = p_registration_number
       and lower(trim(coalesce(u.email, p.email, ''))) = lower(trim(p_email))
       and (saved.stored_dob is null
            or saved.stored_dob = p_date_of_birth::text)
       and (length(coalesce(saved.stored_phone, '')) <> 10
            or saved.stored_phone = v_phone)
  ) into v_matched;

  return case when v_matched then 'matched' else 'mismatch' end;
end;
$$;
revoke all on function public.verify_password_reset_details_v2(text, numeric, date, text)
  from public;
grant execute on function public.verify_password_reset_details_v2(text, numeric, date, text)
  to anon, authenticated;

-- Purana boolean wala check bhi wahi naye niyam use kare, taaki
-- purana app version bhi sahi details par na atke.
create or replace function public.verify_password_reset_details(
  p_email text,
  p_registration_number numeric,
  p_date_of_birth date,
  p_phone_number text
) returns boolean
language sql security definer set search_path = public, pg_temp
as $$
  select public.verify_password_reset_details_v2(
    p_email, p_registration_number, p_date_of_birth, p_phone_number
  ) = 'matched';
$$;
revoke all on function public.verify_password_reset_details(text, numeric, date, text)
  from public;
grant execute on function public.verify_password_reset_details(text, numeric, date, text)
  to anon, authenticated;

commit;
