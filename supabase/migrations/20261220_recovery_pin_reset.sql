-- Recovery PIN forgot + dusra raasta (20 Dec 2026, Varun approved).
-- PIN bhoolne par bhi data na khoye: key ki dusri band copy server
-- par rehti hai, vault secret se band. Woh sirf tab khulti hai jab
-- user ka session email OTP se confirm ho chuka ho (password_reset_
-- otp_uses mein taaza record) aur security details (registration,
-- date of birth, phone) profile se match hon. Galat details par
-- kuch nahi milta. Journal/gratitude/messages delete kabhi nahi.
-- OTP kitni bhi baar manga sakte hain: use ka record sirf record
-- hai, dusri baar rokne wali limit hata di gayi hai.

begin;

create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists account_recovery_wrap text;

-- Vault secret ek baar banta hai. Vault na ho to ye hissa chup-chaap
-- skip hota hai aur RPCs false/null dete hain, app PIN raaste par
-- chalta rehta hai.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'supabase_vault')
     and not exists (
       select 1 from vault.secrets where name = 'calm_recovery_wrap_key'
     ) then
    perform vault.create_secret(
      encode(gen_random_bytes(32), 'hex'),
      'calm_recovery_wrap_key',
      'Calm Space account recovery wrap key'
    );
  end if;
exception when others then
  raise notice 'Recovery vault secret skipped: %', sqlerrm;
end $$;

create or replace function public.recovery_wrap_secret()
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select decrypted_secret from vault.decrypted_secrets
   where name = 'calm_recovery_wrap_key' limit 1;
$$;
revoke all on function public.recovery_wrap_secret()
  from public, anon, authenticated;

create or replace function public.set_account_recovery_wrap(p_secret text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_key text;
begin
  if auth.uid() is null or p_secret is null or length(p_secret) < 20 then
    return false;
  end if;
  v_key := public.recovery_wrap_secret();
  if v_key is null then return false; end if;
  update public.profiles
     set account_recovery_wrap = encode(
       pgp_sym_encrypt(p_secret, v_key), 'base64')
   where id = auth.uid();
  return found;
exception when others then
  return false;
end;
$$;
revoke all on function public.set_account_recovery_wrap(text) from public, anon;
grant execute on function public.set_account_recovery_wrap(text) to authenticated;

create or replace function public.has_account_recovery_wrap()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and account_recovery_wrap is not null
  );
$$;
revoke all on function public.has_account_recovery_wrap() from public, anon;
grant execute on function public.has_account_recovery_wrap() to authenticated;

create or replace function public.get_account_recovery_wrap(
  p_registration_number numeric,
  p_date_of_birth date,
  p_phone_number text
) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_key text;
  v_wrap text;
  v_phone text := right(regexp_replace(coalesce(p_phone_number, ''), '\D', '', 'g'), 10);
begin
  if auth.uid() is null or p_registration_number is null
     or p_date_of_birth is null or length(v_phone) <> 10 then
    return null;
  end if;
  -- Email OTP taaza confirm hua ho tabhi band copy khulegi.
  if not exists (
    select 1 from public.password_reset_otp_uses
     where user_id = auth.uid()
       and used_at > now() - interval '15 minutes'
  ) then
    return null;
  end if;
  select account_recovery_wrap into v_wrap
    from public.profiles
   where id = auth.uid()
     and registration_number = p_registration_number
     and date_of_birth::date = p_date_of_birth
     and right(regexp_replace(coalesce(phone_number::text, ''), '\D', '', 'g'), 10) = v_phone;
  if v_wrap is null then return null; end if;
  v_key := public.recovery_wrap_secret();
  if v_key is null then return null; end if;
  return pgp_sym_decrypt(decode(v_wrap, 'base64'), v_key);
exception when others then
  return null;
end;
$$;
revoke all on function public.get_account_recovery_wrap(numeric, date, text)
  from public, anon;
grant execute on function public.get_account_recovery_wrap(numeric, date, text)
  to authenticated;

-- OTP use record: limit nahi, kitni bhi baar naya OTP chalega.
create or replace function public.mark_reset_otp_used()
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  insert into public.password_reset_otp_uses (user_id) values (auth.uid());
  return true;
end;
$$;
revoke all on function public.mark_reset_otp_used() from public, anon;
grant execute on function public.mark_reset_otp_used() to authenticated;

commit;
