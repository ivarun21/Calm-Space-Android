-- Phone Updates system poora hatao (Varun, 25 Dec 2026).
-- Admin > Moderation > Phone Updates tab, toggle, phone list —
-- sab gaya. OTA ab har phone me seedha jata hai, koi select nahi.
-- Ye file live chalane se purani table/function database se bhi
-- ud jayenge. Dobara chalana safe hai.

do $$
declare
  fn text;
  sig text;
begin
  foreach fn in array array[
    'record_phone_device', 'admin_phone_devices',
    'admin_set_phone_updates', 'admin_publish_all_updates',
    'admin_ota_published_id', 'phone_update_allowed',
    'mark_phone_logged_out', 'report_phone_device',
    'logout_phone_session'
  ] loop
    for sig in
      select p.oid::regprocedure::text
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = fn
    loop
      execute 'drop function if exists ' || sig || ' cascade';
    end loop;
  end loop;
end $$;

drop table if exists public.phone_devices cascade;
drop table if exists public.phone_sessions cascade;
drop table if exists public.ota_publish cascade;
