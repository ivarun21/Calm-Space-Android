-- Database hardening (20 Dec 2026, Varun approved, live apply pending).
-- Maksad: database/API kisi unknown ke haath lage to private data na
-- padh paye, chhedkhani na kar paye. User details sirf admin ko.
--
-- 1. profiles ke secret column (recovery PIN hash, band key copies)
--    API se kisi ko nahi dikhenge, khud user ko bhi nahi. Sirf
--    security-definer RPC unhe chhoote hain.
-- 2. Anon (bina login) ko public tables par koi adhikaar nahi,
--    sirf help form insert bacha hai (login se pehle help).
-- 3. Anon sirf wahi function chala sakta hai jo login se pehle
--    chahiye: login email lookup, username/registration check,
--    forgot-password details check. Baaki sab band.
-- 4. Storage media/library sirf login ke baad padha jayega.
--    NOTE: bucket ka "public" flag dashboard mein alag se band
--    karna hoga, warna public URL policy ko bypass karta hai.
--    App ke image URL signed/authenticated hone chahiye, ye phone
--    par check karke hi live karna.

begin;

-- 1. Secret columns chhupao: table SELECT hata kar baaki column do.
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ')
    into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name not in (
       'recovery_pin_hash', 'recovery_key_wrap', 'account_recovery_wrap'
     );
  revoke select on table public.profiles from authenticated, anon;
  execute format('grant select (%s) on table public.profiles to authenticated', cols);
end $$;

-- 2. Anon ko tables se bahar, help insert ke alawa.
do $$
declare t record;
begin
  for t in
    select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('revoke all on table public.%I from anon', t.tablename);
  end loop;
end $$;
grant insert on table public.help to anon;

-- 3. Anon function allowlist.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname not in (
         'get_login_email', 'check_username_exists',
         'check_registration_exists', 'verify_password_reset_details'
       )
  loop
    execute format('revoke execute on function %s from anon, public', f.sig);
  end loop;
end $$;

-- 4. Storage sirf authenticated.
drop policy if exists "media_public_read" on storage.objects;
create policy "media_authenticated_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'media');
drop policy if exists "library_pdfs_public_read" on storage.objects;
create policy "library_pdfs_authenticated_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'library_pdfs');

commit;
