-- Activity logs: auto-delete band, manual delete sirf ek mahine se purani.
-- Varun ka rule (19 Dec 2026): activity ek mahina save rahe, apne aap
-- delete na ho. Admin delete kar sakta hai, lekin ek mahine se nayi
-- activity kabhi delete nahi hogi — ye rule yahan database mein bhi hai.
-- YE FILE ABHI LIVE APPLY NAHI HUI. Varun ki haan ke baad hi chalegi.

begin;

-- 1. log_activity() se auto-delete hatao: ab har nayi activity par
--    30 din purani rows apne aap delete nahi hongi.
create or replace function public.log_activity(
  p_action text, p_target_type text, p_target_id text,
  p_details jsonb default '{}'::jsonb
) returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_name text; v_role text;
begin
  if auth.uid() is null then return; end if;
  select name, type::text into v_name, v_role
    from public.profiles where id = auth.uid();
  insert into public.audit_log
    (actor_id, actor_name, actor_role, action, target_type, target_id, details)
  values (auth.uid(), v_name, v_role, p_action, p_target_type, p_target_id,
          coalesce(p_details, '{}'::jsonb));
exception when others then
  null; -- logging must never block the activity itself
end;
$$;
revoke all on function public.log_activity(text, text, text, jsonb)
  from public, anon, authenticated;

-- 2. Roz wala auto-purge cron band karo (agar laga hua hai).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('calm-space-activity-log-purge');
  end if;
exception when others then
  null;
end $$;

-- 3. Purana purge function hatao, taaki koi aur raasta auto-delete ka na rahe.
drop function if exists public.purge_old_activity_logs();

-- 4. Admin manual delete: sirf ek mahine se purani activity.
--    p_from/p_to date range hai; range jo bhi ho, ek mahine se nayi
--    row is function se delete ho hi nahi sakti.
create or replace function public.admin_delete_old_activity_logs(
  p_from timestamptz default null,
  p_to timestamptz default null
) returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_deleted integer;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can delete activity logs';
  end if;
  delete from public.audit_log
   where created_at < now() - interval '1 month'
     and (p_from is null or created_at >= p_from)
     and (p_to is null or created_at <= p_to);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.admin_delete_old_activity_logs(timestamptz, timestamptz)
  from public, anon;
grant execute on function public.admin_delete_old_activity_logs(timestamptz, timestamptz)
  to authenticated;

-- 5. Table par seedha DELETE policy ab bhi nahi hai: delete ka ek hi
--    raasta upar wala function hai, jo ek-mahina rule khud lagata hai.

commit;
