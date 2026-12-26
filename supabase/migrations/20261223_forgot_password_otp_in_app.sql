-- Forgot Password OTP app mein (23 Dec 2026, Varun ka pakka faisla).
-- Kram: pehle saare security sawal (registration, date of birth,
-- phone) aur email account se theek match hon, tabhi OTP banta
-- hai. OTP password_reset_otps table mein save hota hai aur app
-- mein dikhta hai. User neeche wale box mein wahi OTP daalta hai,
-- sahi ho to New Password aur Confirm Password aata hai aur
-- password badal jata hai. Login par Security PIN ek baar phir
-- poochha jata hai (app ka purana niyam).
--
-- OTP app mein dikhta hai, isliye yahan khali DOB/phone wala
-- dheela niyam nahi chalega: profile mein jo DOB aur phone save
-- hai wahi match hona zaroori hai, warna OTP bane hi nahi.
-- OTP 5 minute valid, ek baar use, 5 galat koshish par band.
-- Har baar OTP bane to table mein ek nayi row judti hai, purani
-- row delete nahi hoti. Naya OTP banne par purana unused OTP
-- band ho jata hai, lekin uski row table mein rehti hai.
-- Details check ki limit wahi: 5 koshish per ghanta per
-- registration number.
--
-- Varun ki haan ke bina live par mat lagao. Ye SQL lagne se pehle
-- app "service is not ready" wala saaf message dikhayega.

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

-- Saare security sawal aur email theek hon tabhi OTP banao aur
-- app ko dikhao. Galat details par sirf 'mismatch', ye nahi
-- bataya jata kaunsi detail galat thi.
create or replace function public.request_password_reset_otp(
  p_email text,
  p_registration_number numeric,
  p_date_of_birth date,
  p_phone_number text
) returns jsonb
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid;
  v_recent integer;
  v_otp text;
  v_random bytea := extensions.gen_random_bytes(3);
  v_phone text := right(regexp_replace(coalesce(p_phone_number, ''), '\D', '', 'g'), 10);
begin
  if p_email is null or p_registration_number is null
     or p_date_of_birth is null or length(v_phone) <> 10 then
    return jsonb_build_object('status', 'mismatch');
  end if;

  delete from public.password_reset_attempts
   where attempted_at < now() - interval '1 day';
  select count(*) into v_recent
    from public.password_reset_attempts
   where registration_number = p_registration_number
     and attempted_at > now() - interval '1 hour';
  if v_recent >= 5 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  insert into public.password_reset_attempts (registration_number)
  values (p_registration_number);

  -- Sakht match: registration + email + save ki hui DOB + save
  -- kiya hua phone, chaaron theek hon tabhi OTP bane.
  select p.id into v_user_id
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
     and saved.stored_dob = p_date_of_birth::text
     and length(coalesce(saved.stored_phone, '')) = 10
     and saved.stored_phone = v_phone
   limit 1;
  if v_user_id is null then
    return jsonb_build_object('status', 'mismatch');
  end if;

  -- Purana unused OTP band, sirf naya wala chalega.
  update public.password_reset_otps
     set used_at = now()
   where user_id = v_user_id
     and used_at is null;

  -- Har baar nayi row: purani row par OTP kabhi overwrite nahi.
  v_otp := lpad(
    (100000 + (get_byte(v_random, 0) * 65536
               + get_byte(v_random, 1) * 256
               + get_byte(v_random, 2)) % 900000)::text,
    6, '0');
  insert into public.password_reset_otps (user_id, otp_code, expires_at)
  values (v_user_id, v_otp, now() + interval '5 minutes');

  return jsonb_build_object(
    'status', 'ok',
    'otp', v_otp,
    'expires_in_seconds', 300
  );
end;
$$;
revoke all on function public.request_password_reset_otp(text, numeric, date, text)
  from public;
grant execute on function public.request_password_reset_otp(text, numeric, date, text)
  to anon, authenticated;

-- OTP jaancho, bina use kiye. Sahi ho to app New Password aur
-- Confirm Password wale box dikhata hai. Galat koshish gini
-- jati hai, 5 galat par OTP band.
create or replace function public.check_password_reset_otp(
  p_email text,
  p_otp text
) returns text
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid;
  v_row public.password_reset_otps%rowtype;
begin
  if p_email is null or coalesce(p_otp, '') !~ '^\d{6}$' then
    return 'wrong';
  end if;
  select u.id into v_user_id
    from auth.users u
   where lower(trim(coalesce(u.email, ''))) = lower(trim(p_email))
   limit 1;
  if v_user_id is null then
    return 'wrong';
  end if;
  select * into v_row
    from public.password_reset_otps
   where user_id = v_user_id
     and used_at is null
   order by created_at desc
   limit 1
   for update;
  if v_row.id is null or v_row.expires_at <= now() then
    return 'expired';
  end if;
  if v_row.attempts >= 5 then
    return 'too_many_attempts';
  end if;
  if v_row.otp_code <> p_otp then
    update public.password_reset_otps
       set attempts = attempts + 1
     where id = v_row.id;
    return case when v_row.attempts + 1 >= 5
                then 'too_many_attempts' else 'wrong' end;
  end if;
  return 'ok';
end;
$$;
revoke all on function public.check_password_reset_otp(text, text) from public;
grant execute on function public.check_password_reset_otp(text, text)
  to anon, authenticated;

-- OTP sahi ho tabhi password badlo. OTP ek baar use hokar band,
-- purane session bhi band, taaki naye password se hi login ho.
-- user_id app ko milta hai taaki login par Security PIN ek baar
-- poochhne wala niyam is phone par bhi lage.
create or replace function public.reset_password_with_otp_v2(
  p_email text,
  p_otp text,
  p_new_password text
) returns jsonb
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid;
  v_row public.password_reset_otps%rowtype;
begin
  if p_email is null or coalesce(p_otp, '') !~ '^\d{6}$' then
    return jsonb_build_object('status', 'wrong');
  end if;
  if p_new_password is null or length(p_new_password) < 8
     or octet_length(p_new_password) > 72 then
    return jsonb_build_object('status', 'weak_password');
  end if;
  select u.id into v_user_id
    from auth.users u
   where lower(trim(coalesce(u.email, ''))) = lower(trim(p_email))
   limit 1;
  if v_user_id is null then
    return jsonb_build_object('status', 'wrong');
  end if;
  select * into v_row
    from public.password_reset_otps
   where user_id = v_user_id
     and used_at is null
   order by created_at desc
   limit 1
   for update;
  if v_row.id is null or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  if v_row.attempts >= 5 then
    return jsonb_build_object('status', 'too_many_attempts');
  end if;
  if v_row.otp_code <> p_otp then
    update public.password_reset_otps
       set attempts = attempts + 1
     where id = v_row.id;
    return jsonb_build_object('status',
      case when v_row.attempts + 1 >= 5
           then 'too_many_attempts' else 'wrong' end);
  end if;

  update public.password_reset_otps
     set used_at = now()
   where id = v_row.id;
  update auth.users
     set encrypted_password = extensions.crypt(
           p_new_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = v_user_id;
  if not found then
    return jsonb_build_object('status', 'wrong');
  end if;
  begin
    perform public.kill_user_sessions(v_user_id);
  exception when others then null;
  end;
  return jsonb_build_object('status', 'ok', 'user_id', v_user_id);
end;
$$;
revoke all on function public.reset_password_with_otp_v2(text, text, text)
  from public;
grant execute on function public.reset_password_with_otp_v2(text, text, text)
  to anon, authenticated;

commit;
