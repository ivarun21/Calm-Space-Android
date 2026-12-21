-- Database hardening SAFE version (21 Dec 2026).
-- Pehle signed-URL wala app build phone par check ho, PHIR ye chalao.
-- Bucket public band isi SQL mein hai: purane app build mein photo
-- tootegi, naye build mein signed URL se chalegi.
--
-- 1. profiles ke gupt column (PIN hash, band key) API se band.
-- 2. Bina login (anon) ko table/view band, sirf help insert.
-- 3. Bina login sirf login-se-pehle wale function; login ke baad
--    wale saare function authenticated ko wapas diye gaye hain
--    (purana SQL ye nahi karta tha, app ke RPC toot sakte the).
-- 4. media/library_pdfs bucket private, sirf login ke baad read.

begin;

-- 1. Secret columns chhupao.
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

-- 2. Anon ko tables + views se bahar, help insert ke alawa.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke all on table public.%I from anon', t.tablename);
  end loop;
  for t in select viewname from pg_views where schemaname = 'public' loop
    execute format('revoke all on table public.%I from anon', t.viewname);
  end loop;
  for t in select sequence_name from information_schema.sequences
           where sequence_schema = 'public' loop
    execute format('grant usage on sequence public.%I to anon', t.sequence_name);
  end loop;
end $$;
grant insert on table public.help to anon;

-- 3. Function: anon allowlist, baaki authenticated.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
  loop
    execute format('revoke execute on function %s from anon, public', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
    if f.proname in (
      'get_login_email', 'check_username_exists',
      'check_registration_exists', 'check_phone_exists',
      'verify_password_reset_details',
      'login_block_status', 'record_login_attempt',
      'create_password_reset_otp', 'reveal_password_reset_otp',
      'verify_password_reset_otp', 'reset_password_with_otp'
    ) then
      execute format('grant execute on function %s to anon', f.sig);
    end if;
  end loop;
end $$;

-- 4. Storage private: policy + bucket public flag band.
drop policy if exists "media_public_read" on storage.objects;
drop policy if exists "media_authenticated_read" on storage.objects;
create policy "media_authenticated_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'media');
drop policy if exists "library_pdfs_public_read" on storage.objects;
drop policy if exists "library_pdfs_authenticated_read" on storage.objects;
create policy "library_pdfs_authenticated_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'library_pdfs');
update storage.buckets set public = false
 where id in ('media', 'library_pdfs');

commit;

-- Verify (alag chalao):
-- select id, public from storage.buckets where id in ('media','library_pdfs');
-- dono public = false aana chahiye.
