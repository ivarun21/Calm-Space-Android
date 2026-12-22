-- Database log error fix (22 Dec 2026).
-- Log me ye error aa rahe the:
--   permission denied for table profiles
--   permission denied for function get_my_profile / set_recovery_pin
--   invalid column for filter receiver_id / id
-- App wala hissa code me theek ho gaya hai (session na ho to call
-- hi nahi jati, DELETE par realtime filter nahi lagta). Ye SQL
-- server taraf ki pakki haalat ke liye hai: login wale user ko
-- apne function aur profiles ke surakshit column milte rahein,
-- aur realtime UPDATE/DELETE filter ke liye poori purani row mile.
-- Gupt column (PIN hash, band key) ab bhi band rahenge, anon ko
-- kuch nahi milega. Varun ki haan ke bina live par mat lagao.

begin;

-- 1. Realtime filter (receiver_id, expert_id, peer_id, id) ke
-- liye purani row poori mile, warna "invalid column for filter".
alter table public.messages replica identity full;
alter table public.profiles replica identity full;
alter table public.book_request replica identity full;
alter table public.student_schedule replica identity full;

-- 2. Login wale user ko profiles ke surakshit column pakke milen.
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
grant insert, update, delete on table public.profiles to authenticated;
revoke all on table public.profiles from anon;

-- 3. App ke login-baad wale function authenticated ko pakke milen.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'get_my_profile', 'set_recovery_pin', 'has_recovery_pin',
         'get_recovery_wrap', 'set_account_recovery_wrap',
         'has_account_recovery_wrap', 'get_account_recovery_wrap'
       )
  loop
    execute format('revoke execute on function %s from anon, public', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

commit;
