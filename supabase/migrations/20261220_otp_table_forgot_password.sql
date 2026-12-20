-- Forgot Password OTP table flow (20 Dec 2026, Varun ka order).
-- Email server galat hai, isliye OTP email se nahi jata. Kram
-- (Varun, 20 Dec 2026): pehle email, Send Code dabate hi OTP
-- table mein nayi row banti hai, uske baad security questions
-- (registration, DOB, phone) poochhe jate hain. OTP tabhi dikhta
-- hai jab sawal sahi hon, app mein email jaisa, masked email ke
-- saath. Phir user 6-digit daalta hai, row se match hota hai,
-- New + Confirm Password aata hai, password badal jata hai.
-- Sawal galat hon to OTP dikhta hi nahi.
-- Niyam: OTP bilkul random 6-digit, koi pattern nahi. Ek user ko
-- 5 OTP ke baad aadhe ghante ka lock (30 minute mein 5 se zyada
-- OTP nahi banege). Usi din wahi OTP dobara kabhi nahi milega.
-- Har OTP ek baar, 5 minute valid. Jitne OTP banein sab kaam
-- aayein: naya OTP banne par purane band nahi hote, jo bhi
-- samay ke andar aur unused hai woh chalega.
-- OTP table sabke liye band hai (RLS + revoke), sirf neeche wale
-- function hi row banate, dikhate aur match karte hain.

begin;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.password_reset_otps (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  otp_code text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '5 minutes',
  used_at timestamptz,
  attempts integer not null default 0
);
create index if not exists password_reset_otps_user_time_idx
  on public.password_reset_otps (user_id, created_at desc);
alter table public.password_reset_otps enable row level security;
revoke all on table public.password_reset_otps
  from public, anon, authenticated;

-- Send Code dabate hi OTP row banao. OTP abhi dikhaya nahi jata,
-- woh security sawal sahi hone par hi dikhega. Account na ho to
-- bhi true, taaki pata na chale account hai ya nahi. Lock laga
-- ho to false.
create or replace function public.create_password_reset_otp(
  p_email text
) returns boolean
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid;
  v_recent integer;
  v_otp text;
  v_tries integer := 0;
begin
  if p_email is null then
    return false;
  end if;
  select u.id into v_user_id
    from auth.users u
   where lower(coalesce(u.email, '')) = lower(trim(p_email))
   limit 1;
  if v_user_id is null then
    return true;
  end if;

  -- Lock: 30 minute mein 5 OTP ban chuke hon to naya nahi banege,
  -- aadhe ghante ka lock. Purani rows saaf rakho, par aaj ki rows
  -- same-day wala niyam jaanchne ke liye rehne do.
  delete from public.password_reset_otps
   where created_at < now() - interval '2 days';
  select count(*) into v_recent
    from public.password_reset_otps
   where user_id = v_user_id
     and created_at > now() - interval '30 minutes';
  if v_recent >= 5 then
    return false;
  end if;

  -- Bilkul random 6-digit, koi pattern nahi. Usi din wahi OTP
  -- dobara kabhi nahi: aaj ki rows se mil jaye to naya banao.
  loop
    v_tries := v_tries + 1;
    v_otp := lpad((100000 + floor(random() * 900000)::integer)::text, 6, '0');
    exit when not exists (
      select 1 from public.password_reset_otps
       where user_id = v_user_id
         and otp_code = v_otp
         and (created_at at time zone 'Asia/Kolkata')::date
             = (now() at time zone 'Asia/Kolkata')::date
    ) or v_tries >= 50;
  end loop;

  insert into public.password_reset_otps (user_id, otp_code)
  values (v_user_id, v_otp);
  return true;
end;
$$;
revoke all on function public.create_password_reset_otp(text) from public;
grant execute on function public.create_password_reset_otp(text)
  to anon, authenticated;

-- Security sawal sahi hon tabhi OTP dikhao. Galat sawal, account
-- na ho, ya lock laga ho: null, kuch reveal nahi hota ki kaun si
-- cheez galat thi. Row ka samay khatam ho gaya ho to sawal sahi
-- hone par nayi row banakar wahi OTP dikha do, user atke nahi.
create or replace function public.reveal_password_reset_otp(
  p_email text,
  p_registration_number numeric,
  p_date_of_birth date,
  p_phone_number text
) returns text
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid;
  v_otp text;
  v_phone text := right(regexp_replace(coalesce(p_phone_number, ''), '\D', '', 'g'), 10);
begin
  if p_email is null or p_registration_number is null
     or p_date_of_birth is null or length(v_phone) <> 10 then
    return null;
  end if;

  -- Security questions: registration + DOB + phone + email,
  -- chaaron profile se milne chahiye.
  select p.id into v_user_id
    from public.profiles p
    left join auth.users u on u.id = p.id
   where p.registration_number = p_registration_number
     and lower(coalesce(u.email, p.email, '')) = lower(trim(p_email))
     and p.date_of_birth::date = p_date_of_birth
     and right(regexp_replace(coalesce(p.phone_number::text, ''), '\D', '', 'g'), 10) = v_phone
   limit 1;
  if v_user_id is null then
    return null;
  end if;

  select otp_code into v_otp
    from public.password_reset_otps
   where user_id = v_user_id
     and used_at is null
     and expires_at > now()
   order by created_at desc
   limit 1;
  if v_otp is not null then
    return v_otp;
  end if;

  -- Samay khatam: nayi row banao, lock ka niyam phir bhi lagega.
  if not public.create_password_reset_otp(p_email) then
    return null;
  end if;
  select otp_code into v_otp
    from public.password_reset_otps
   where user_id = v_user_id
     and used_at is null
     and expires_at > now()
   order by created_at desc
   limit 1;
  return v_otp;
end;
$$;
revoke all on function public.reveal_password_reset_otp(text, numeric, date, text)
  from public;
grant execute on function public.reveal_password_reset_otp(text, numeric, date, text)
  to anon, authenticated;

-- OTP match jaancho, bina use kiye. Password wali screen par
-- jaane se pehle ye chalta hai. Galat koshish gin lo, ek row par
-- 5 galat ke baad woh row band, baaki OTP phir bhi chalein.
create or replace function public.verify_password_reset_otp(
  p_email text,
  p_otp text
) returns boolean
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid;
  v_row_id bigint;
begin
  if p_email is null or p_otp !~ '^\d{6}$' then
    return false;
  end if;
  select u.id into v_user_id
    from auth.users u
   where lower(coalesce(u.email, '')) = lower(trim(p_email))
   limit 1;
  if v_user_id is null then
    return false;
  end if;
  select id into v_row_id
    from public.password_reset_otps
   where user_id = v_user_id
     and otp_code = p_otp
     and used_at is null
     and expires_at > now()
     and attempts < 5
   order by created_at desc
   limit 1;
  if v_row_id is not null then
    return true;
  end if;
  -- Galat OTP: jo rows abhi zinda hain un par koshish gino.
  update public.password_reset_otps
     set attempts = attempts + 1
   where user_id = v_user_id
     and used_at is null
     and expires_at > now();
  return false;
end;
$$;
revoke all on function public.verify_password_reset_otp(text, text) from public;
grant execute on function public.verify_password_reset_otp(text, text)
  to anon, authenticated;

-- OTP match ho tabhi password badlo, OTP ek baar use hokar band.
-- Jitne OTP bane the sab mein se jo daala gaya wahi use hota hai.
create or replace function public.reset_password_with_otp(
  p_email text,
  p_otp text,
  p_new_password text
) returns boolean
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid;
  v_row_id bigint;
begin
  if p_email is null or p_otp !~ '^\d{6}$'
     or p_new_password is null or length(p_new_password) < 6 then
    return false;
  end if;
  select u.id into v_user_id
    from auth.users u
   where lower(coalesce(u.email, '')) = lower(trim(p_email))
   limit 1;
  if v_user_id is null then
    return false;
  end if;
  select id into v_row_id
    from public.password_reset_otps
   where user_id = v_user_id
     and otp_code = p_otp
     and used_at is null
     and expires_at > now()
     and attempts < 5
   order by created_at desc
   limit 1
   for update;
  if v_row_id is null then
    update public.password_reset_otps
       set attempts = attempts + 1
     where user_id = v_user_id
       and used_at is null
       and expires_at > now();
    return false;
  end if;
  update public.password_reset_otps
     set used_at = now()
   where id = v_row_id;
  update auth.users
     set encrypted_password = crypt(p_new_password, gen_salt('bf')),
         updated_at = now()
   where id = v_user_id;
  return found;
end;
$$;
revoke all on function public.reset_password_with_otp(text, text, text) from public;
grant execute on function public.reset_password_with_otp(text, text, text)
  to anon, authenticated;

commit;
