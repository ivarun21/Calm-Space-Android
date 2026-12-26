-- Admin data management + auto-retention (20 Dec 2026).
-- THIS FILE HAS NOT BEEN APPLIED LIVE. It runs only after Varun's yes.
--
-- What it adds:
--   1. admin_delete_user(target_user_id): admin deletes another user
--      completely (profile + auth + all rows via cleanup_user_rows
--      from 20261216_delete_my_account_v3.sql). Refuses: non-admin
--      caller, deleting yourself, deleting any ADMIN account, and
--      deleting the one admin email — the one-admin lock cannot
--      break through here.
--   2. admin_cleanup_data(p_category, p_older_than_days): admin
--      deletes old operational rows from the panel's Data Cleanup
--      section. Category allowlist + minimum age per category are
--      enforced here, so the app can never delete fresh data.
--      Private content (messages, journal, mood, gratitude, booking
--      reasons) is NOT a category and can never be bulk-deleted.
--   3. Auto-retention: a daily pg_cron job (only if pg_cron is
--      enabled) deletes SOS locations older than 30 days,
--      announcements older than 180 days, resolved reports older
--      than 180 days and schedule slots older than 90 days, so the
--      database manages itself however much data grows.
--      Activity logs are NOT auto-deleted (19 Dec rule: manual
--      delete only, older than one month). Help messages are NOT
--      auto-deleted either (support record; admin deletes manually).
--   4. Indexes the cleanup/count queries need.
--
-- Dependency: public.cleanup_user_rows(uuid, numeric, text) and
-- public.is_admin() must already exist (earlier migrations).

begin;

-- ------------------------------------------------------------------
-- 1. Admin deletes a user
-- ------------------------------------------------------------------
create or replace function public.admin_delete_user(target_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin uuid := auth.uid();
  v_reg numeric;
  v_email text;
  v_name text;
  v_role text;
  v_admin_name text;
begin
  if v_admin is null or not public.is_admin() then
    raise exception 'Only an admin can delete a user';
  end if;
  if target_user_id is null or target_user_id = v_admin then
    raise exception 'You cannot delete your own account from here';
  end if;

  select registration_number, email, name, type::text
    into v_reg, v_email, v_name, v_role
    from public.profiles where id = target_user_id;
  if v_email is null then
    select email into v_email from auth.users where id = target_user_id;
  end if;
  if v_role = 'ADMIN'
     or lower(coalesce(v_email, '')) = 'calmspaces.admin@sgtuniversity.org' then
    raise exception 'The admin account cannot be deleted';
  end if;
  if not exists (select 1 from public.profiles where id = target_user_id)
     and not exists (select 1 from auth.users where id = target_user_id) then
    raise exception 'User not found';
  end if;

  select name into v_admin_name from public.profiles where id = v_admin;
  begin
    insert into public.audit_log
      (actor_id, actor_name, actor_role, action, target_type, target_id, details)
    values (v_admin, v_admin_name, 'ADMIN', 'admin.user.delete', 'profiles',
            target_user_id::text,
            jsonb_build_object('deleted_name', v_name, 'deleted_role', v_role));
  exception when others then null;
  end;

  perform public.cleanup_user_rows(target_user_id, v_reg, v_email);

  delete from public.profiles where id = target_user_id;
  delete from auth.users where id = target_user_id;

  if exists (select 1 from public.profiles where id = target_user_id)
     or exists (select 1 from auth.users where id = target_user_id) then
    raise exception 'DELETE_NOT_COMPLETE';
  end if;

  return true;
end;
$$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- ------------------------------------------------------------------
-- 2. Admin data cleanup (manual, from the panel, with counts)
--    Minimum ages: the app asks for 90/30 days; the database refuses
--    anything younger than the floor even if the app is bypassed.
-- ------------------------------------------------------------------
create or replace function public.admin_cleanup_data(
  p_category text,
  p_older_than_days integer
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted integer := 0;
  v_part integer := 0;
  v_floor integer;
  v_days integer;
  v_admin_name text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can clean up data';
  end if;

  v_floor := case p_category
    when 'announcements' then 30
    when 'sos_locations' then 7
    when 'help_messages' then 30
    when 'resolved_reports' then 30
    when 'past_schedules' then 7
    else null
  end;
  if v_floor is null then
    raise exception 'Unknown cleanup category';
  end if;
  v_days := greatest(coalesce(p_older_than_days, v_floor), v_floor);

  if p_category = 'announcements' then
    delete from public.notifications
     where created_at < now() - make_interval(days => v_days);
    get diagnostics v_deleted = row_count;
  elsif p_category = 'sos_locations' then
    delete from public.student_locations
     where shared_at < now() - make_interval(days => v_days);
    get diagnostics v_deleted = row_count;
  elsif p_category = 'help_messages' then
    delete from public.help
     where created_at < now() - make_interval(days => v_days);
    get diagnostics v_deleted = row_count;
  elsif p_category = 'resolved_reports' then
    delete from public.content_reports
     where status in ('actioned', 'dismissed')
       and created_at < now() - make_interval(days => v_days);
    get diagnostics v_deleted = row_count;
  elsif p_category = 'past_schedules' then
    delete from public.expert_schedule
     where date < (current_date - v_days);
    get diagnostics v_deleted = row_count;
    delete from public.student_schedule
     where date < (current_date - v_days);
    get diagnostics v_part = row_count;
    v_deleted := v_deleted + v_part;
  end if;

  select name into v_admin_name from public.profiles where id = auth.uid();
  begin
    insert into public.audit_log
      (actor_id, actor_name, actor_role, action, target_type, target_id, details)
    values (auth.uid(), v_admin_name, 'ADMIN', 'admin.data.cleanup',
            p_category, null,
            jsonb_build_object('older_than_days', v_days,
                               'deleted', v_deleted));
  exception when others then null;
  end;

  return v_deleted;
end;
$$;
revoke all on function public.admin_cleanup_data(text, integer)
  from public, anon;
grant execute on function public.admin_cleanup_data(text, integer)
  to authenticated;

-- ------------------------------------------------------------------
-- 3. Auto-retention (daily, only if pg_cron is enabled)
--    Conservative ages; activity logs and help messages excluded.
-- ------------------------------------------------------------------
create or replace function public.auto_retention_cleanup()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Old SOS locations: location rows must not pile up forever.
  begin
    delete from public.student_locations
     where shared_at < now() - interval '30 days';
  exception when undefined_table or undefined_column then null;
  end;
  -- Old announcements nobody reads anymore.
  begin
    delete from public.notifications
     where created_at < now() - interval '180 days';
  exception when undefined_table or undefined_column then null;
  end;
  -- Reports already actioned/dismissed long ago.
  begin
    delete from public.content_reports
     where status in ('actioned', 'dismissed')
       and created_at < now() - interval '180 days';
  exception when undefined_table or undefined_column then null;
  end;
  -- Schedule slots long past (bookings themselves stay).
  begin
    delete from public.expert_schedule where date < current_date - 90;
  exception when undefined_table or undefined_column then null;
  end;
  begin
    delete from public.student_schedule where date < current_date - 90;
  exception when undefined_table or undefined_column then null;
  end;
end;
$$;
revoke all on function public.auto_retention_cleanup()
  from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('calm-space-auto-retention')
      where exists (select 1 from cron.job
                     where jobname = 'calm-space-auto-retention');
    perform cron.schedule(
      'calm-space-auto-retention',
      '30 3 * * *',
      'select public.auto_retention_cleanup()'
    );
  else
    raise notice 'pg_cron is not enabled: auto-retention job not scheduled. Enable pg_cron in the Supabase dashboard, then re-run section 3.';
  end if;
exception when others then
  raise notice 'Auto-retention scheduling skipped: %', sqlerrm;
end $$;

-- ------------------------------------------------------------------
-- 4. Indexes for cleanup counts/deletes (skip silently if a table
--    or column is absent on this database)
-- ------------------------------------------------------------------
do $$
declare
  stmt text;
begin
  foreach stmt in array array[
    'create index if not exists notifications_created_idx on public.notifications (created_at)',
    'create index if not exists help_created_idx on public.help (created_at)',
    'create index if not exists content_reports_status_created_idx on public.content_reports (status, created_at)',
    'create index if not exists expert_schedule_date_idx on public.expert_schedule (date)',
    'create index if not exists student_schedule_date_idx on public.student_schedule (date)',
    'create index if not exists audit_log_created_idx on public.audit_log (created_at)',
    'create index if not exists student_locations_shared_idx on public.student_locations (shared_at desc)'
  ]
  loop
    begin
      execute stmt;
    exception when undefined_table or undefined_column then null;
    end;
  end loop;
end $$;

commit;
