-- App usage time (22 Dec 2026).
-- Support Team panel me dikhana hai: is week sab users ne total
-- kitna app use kiya (minutes me), aur har user ka last used.
-- App har minute heartbeat bhejta hai jab app khula ho; ye SQL
-- lagte hi data bharna shuru ho jayega.
--
-- Account delete ho jaye to bhi usage time save rahe: is table me
-- profiles/auth par koi foreign key nahi hai, isliye account
-- delete hone par ye rows nahi udti aur week ka total sahi rehta
-- hai. Naam ki copy bhi saath rehti hai taaki purana record
-- pehchana ja sake.
--
-- Varun ki haan ke bina live par mat lagao.

begin;

create table if not exists public.app_usage_daily (
  user_id uuid not null,
  day date not null,
  seconds integer not null default 0 check (seconds >= 0),
  user_name text,
  last_used_at timestamptz not null default now(),
  primary key (user_id, day)
);

create index if not exists app_usage_daily_day_idx
  on public.app_usage_daily (day);

alter table public.app_usage_daily enable row level security;
revoke all on table public.app_usage_daily from anon, authenticated;
-- Table seedha kisi ko nahi milti: likhna aur padhna sirf neeche
-- wale functions se hota hai.

-- App heartbeat: khule hue app ka time judta hai, last used banta hai.
create or replace function public.record_app_usage(p_seconds integer)
returns void
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_seconds integer := least(greatest(coalesce(p_seconds, 0), 0), 3600);
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_name text;
begin
  if v_user is null then
    return;
  end if;
  select name into v_name from public.profiles where id = v_user;
  insert into public.app_usage_daily (user_id, day, seconds, user_name, last_used_at)
  values (v_user, v_day, v_seconds, v_name, now())
  on conflict (user_id, day) do update
    set seconds = public.app_usage_daily.seconds + excluded.seconds,
        user_name = coalesce(excluded.user_name, public.app_usage_daily.user_name),
        last_used_at = now();
end $$;

revoke all on function public.record_app_usage(integer) from public, anon;
grant execute on function public.record_app_usage(integer) to authenticated;

-- Support Team ke liye: is week (Monday se) roz ka total,
-- daily wise. Home screen par har din ki bottle bar banti hai.
create or replace function public.admin_app_usage_daily()
returns table (day date, total_seconds bigint)
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_week_start date :=
    date_trunc('week', now() at time zone 'Asia/Kolkata')::date;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can see app usage';
  end if;
  return query
    select u.day, coalesce(sum(u.seconds), 0)::bigint
    from public.app_usage_daily u
    where u.day >= v_week_start
    group by u.day
    order by u.day;
end $$;

revoke all on function public.admin_app_usage_daily() from public, anon;
grant execute on function public.admin_app_usage_daily() to authenticated;

-- Support Team ke liye: ek user ka last used aur is week ka time.
create or replace function public.admin_user_app_usage(p_user_id uuid)
returns table (last_used_at timestamptz, week_seconds bigint)
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_week_start date :=
    date_trunc('week', now() at time zone 'Asia/Kolkata')::date;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can see app usage';
  end if;
  return query
    select max(u.last_used_at),
           coalesce(sum(u.seconds) filter (where u.day >= v_week_start), 0)::bigint
    from public.app_usage_daily u
    where u.user_id = p_user_id;
end $$;

revoke all on function public.admin_user_app_usage(uuid) from public, anon;
grant execute on function public.admin_user_app_usage(uuid) to authenticated;

-- Support Team ke liye: ek user ka calendar wise usage, ek
-- month ke har din ka time. User page par calendar banta hai.
create or replace function public.admin_user_app_usage_daily(
  p_user_id uuid, p_month date)
returns table (day date, total_seconds bigint)
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_start date := date_trunc('month', coalesce(p_month, current_date))::date;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can see app usage';
  end if;
  return query
    select u.day, coalesce(sum(u.seconds), 0)::bigint
    from public.app_usage_daily u
    where u.user_id = p_user_id
      and u.day >= v_start
      and u.day < (v_start + interval '1 month')::date
    group by u.day
    order by u.day;
end $$;

revoke all on function public.admin_user_app_usage_daily(uuid, date) from public, anon;
grant execute on function public.admin_user_app_usage_daily(uuid, date) to authenticated;

commit;
