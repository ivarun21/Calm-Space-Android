-- Activity logs: no auto-delete; manual delete only for activity
-- older than one month. Rule (19 Dec 2026): activity stays saved,
-- never deletes itself. An admin can delete it, but activity newer
-- than one month can never be deleted; that rule lives here in the
-- database as well.
-- THIS FILE HAS NOT BEEN APPLIED LIVE. It runs only after approval.

begin;

-- 1. Remove auto-delete from log_activity(): new activity no longer
--    deletes rows older than 30 days by itself.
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

-- 2. Stop the daily auto-purge cron (if it is scheduled).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('calm-space-activity-log-purge');
  end if;
exception when others then
  null;
end $$;

-- 3. Drop the old purge function so no auto-delete path remains.
drop function if exists public.purge_old_activity_logs();

-- 4. Admin manual delete: only activity older than one month.
--    p_from/p_to is the date range; whatever the range, a row newer
--    than one month cannot be deleted through this function.
--    p_user_id null deletes for all users; a user id deletes only
--    that user's activity.
drop function if exists public.admin_delete_old_activity_logs(timestamptz, timestamptz);
create or replace function public.admin_delete_old_activity_logs(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_user_id uuid default null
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
     and (p_to is null or created_at <= p_to)
     and (p_user_id is null or actor_id = p_user_id);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.admin_delete_old_activity_logs(timestamptz, timestamptz, uuid)
  from public, anon;
grant execute on function public.admin_delete_old_activity_logs(timestamptz, timestamptz, uuid)
  to authenticated;

-- 5. There is still no direct DELETE policy on the table: the only
--    delete path is the function above, which enforces the
--    one-month rule itself.

commit;
