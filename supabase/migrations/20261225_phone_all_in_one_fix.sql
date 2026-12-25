-- Phone Updates: ek hi pakki file (Varun, 25 Dec 2026).
-- Dusri SQL file live par column mismatch se fail ho gayi thi,
-- kyunki live table me kuch column the hi nahi aur purane
-- function ke signature bhi alag the. Ye file akeli kaafi hai:
-- pehle saare column jodti hai (jo hai use chhod deti hai),
-- purane function har signature ke saath hata kar naye banati
-- hai, aur kisi ka toggle ON/OFF nahi badalti. Dobara chalane
-- par bhi surakshit hai. Iske baad purani phone wali filein
-- chalane ki zaroorat nahi.

begin;

-- 1) Table aur saare column, jo missing hai wahi judega.
create table if not exists public.phone_devices (
  device_code text primary key
);
alter table public.phone_devices
  add column if not exists device_name text;
alter table public.phone_devices
  add column if not exists device_model text;
alter table public.phone_devices
  add column if not exists ip_address text;
alter table public.phone_devices
  add column if not exists user_id uuid;
alter table public.phone_devices
  add column if not exists user_name text;
alter table public.phone_devices
  add column if not exists user_email text;
alter table public.phone_devices
  add column if not exists user_type text;
alter table public.phone_devices
  add column if not exists updates_enabled boolean not null default false;
alter table public.phone_devices
  add column if not exists app_version text;
alter table public.phone_devices
  add column if not exists update_id text;
alter table public.phone_devices
  add column if not exists runtime_version text;
alter table public.phone_devices
  add column if not exists last_login_at timestamptz;
alter table public.phone_devices
  add column if not exists is_logged_in boolean not null default true;
alter table public.phone_devices
  add column if not exists logged_out_at timestamptz;
alter table public.phone_devices
  add column if not exists stable_id text;
alter table public.phone_devices
  add column if not exists session_token text;
alter table public.phone_devices
  add column if not exists first_seen_at timestamptz not null default now();
alter table public.phone_devices
  add column if not exists last_seen_at timestamptz not null default now();

create index if not exists phone_devices_last_seen_idx
  on public.phone_devices (last_seen_at desc);
create unique index if not exists phone_devices_stable_id_key
  on public.phone_devices (stable_id)
  where stable_id is not null;

alter table public.phone_devices enable row level security;
revoke all on table public.phone_devices from anon, authenticated;

-- 2) Duplicate entry saaf: same account + same model + same
-- phone naam wali purani entry hatao, sabse taaza rakho.
-- Toggle taaza entry wala hi rahega (OFF hai to OFF hi).
with ranked as (
  select device_code,
         row_number() over (
           partition by user_id, device_model, device_name
           order by last_seen_at desc) as rn
  from public.phone_devices
  where user_id is not null
)
delete from public.phone_devices d
  using ranked r
  where d.device_code = r.device_code and r.rn > 1;

-- Jo phone logged out hai, uski purani account detail saaf.
update public.phone_devices
  set user_id = null, user_name = null,
      user_email = null, user_type = null,
      session_token = null
  where is_logged_in = false;

-- 3) Update All ki haalat.
create table if not exists public.ota_publish (
  id boolean primary key default true check (id),
  published_manifest_id text,
  published_at timestamptz
);
insert into public.ota_publish (id) values (true)
  on conflict (id) do nothing;
alter table public.ota_publish enable row level security;
revoke all on table public.ota_publish from anon, authenticated;

-- 4) Purane function har signature ke saath hatao, taaki
-- return type ya column mismatch wala error na aaye.
do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'record_phone_device', 'admin_phone_devices',
        'mark_phone_logged_out', 'admin_set_phone_updates',
        'admin_publish_all_updates', 'admin_ota_published_id',
        'phone_update_allowed')
  loop
    execute 'drop function if exists ' || fn.sig || ' cascade';
  end loop;
end $$;

-- 5) Login/heartbeat par phone ki jaankari save.
create function public.record_phone_device(
  p_device_code text, p_device_name text,
  p_device_model text default null,
  p_app_version text default null,
  p_update_id text default null,
  p_runtime_version text default null,
  p_is_login boolean default false,
  p_stable_id text default null,
  p_session_token text default null)
returns void
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_headers jsonb;
  v_ip text;
  v_name text;
  v_email text;
  v_type text;
  v_old_enabled boolean;
begin
  if v_user is null then
    return;
  end if;
  if p_device_code is null or p_device_code !~ '^[0-9]{6}$' then
    return;
  end if;
  begin
    v_headers := current_setting('request.headers', true)::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_ip := nullif(split_part(
    coalesce(v_headers ->> 'x-forwarded-for',
             v_headers ->> 'x-real-ip', ''), ',', 1), '');
  select p.name, p.email, p.type::text
    into v_name, v_email, v_type
    from public.profiles p where p.id = v_user;

  -- Same phone, naya code (app delete + dobara download):
  -- purani entry ka toggle bacha kar duplicate hata do.
  if p_stable_id is not null then
    select updates_enabled into v_old_enabled
      from public.phone_devices
      where stable_id = p_stable_id
      order by last_seen_at desc
      limit 1;
    delete from public.phone_devices
      where stable_id = p_stable_id
        and device_code <> p_device_code;
  end if;

  insert into public.phone_devices (
    device_code, device_name, device_model, ip_address,
    user_id, user_name, user_email, user_type,
    updates_enabled, app_version, update_id, runtime_version,
    last_login_at, is_logged_in, logged_out_at, last_seen_at,
    stable_id, session_token)
  values (
    p_device_code, left(coalesce(p_device_name, 'Phone'), 120),
    left(p_device_model, 120),
    v_ip, v_user, v_name, v_email, v_type,
    coalesce(v_old_enabled, v_type = 'ADMIN', false),
    left(p_app_version, 40), left(p_update_id, 80),
    left(p_runtime_version, 40), now(), true, null, now(),
    left(p_stable_id, 128), left(p_session_token, 128))
  on conflict (device_code) do update
    set device_name = excluded.device_name,
        device_model = coalesce(excluded.device_model,
                                public.phone_devices.device_model),
        ip_address = coalesce(excluded.ip_address,
                              public.phone_devices.ip_address),
        user_id = excluded.user_id,
        user_name = excluded.user_name,
        user_email = excluded.user_email,
        user_type = excluded.user_type,
        updates_enabled = public.phone_devices.updates_enabled,
        app_version = coalesce(excluded.app_version,
                               public.phone_devices.app_version),
        update_id = coalesce(excluded.update_id,
                             public.phone_devices.update_id),
        runtime_version = coalesce(excluded.runtime_version,
                                   public.phone_devices.runtime_version),
        last_login_at = case
          when coalesce(p_is_login, false)
               or public.phone_devices.user_id is distinct from excluded.user_id
               or public.phone_devices.last_login_at is null
          then now()
          else public.phone_devices.last_login_at end,
        is_logged_in = true,
        logged_out_at = null,
        last_seen_at = now(),
        stable_id = coalesce(excluded.stable_id,
                             public.phone_devices.stable_id),
        session_token = coalesce(excluded.session_token,
                                 public.phone_devices.session_token);
end $$;

revoke all on function public.record_phone_device(
  text, text, text, text, text, text, boolean, text, text)
  from public, anon;
grant execute on function public.record_phone_device(
  text, text, text, text, text, text, boolean, text, text)
  to authenticated;

-- 6) Logout: account detail aur session token delete,
-- phone list me hamesha rahe.
create function public.mark_phone_logged_out(
  p_device_code text)
returns void
language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if p_device_code is null or p_device_code !~ '^[0-9]{6}$' then
    return;
  end if;
  update public.phone_devices
    set is_logged_in = false,
        logged_out_at = now(),
        user_id = null,
        user_name = null,
        user_email = null,
        user_type = null,
        session_token = null
    where device_code = p_device_code;
end $$;

revoke all on function public.mark_phone_logged_out(text)
  from public;
grant execute on function public.mark_phone_logged_out(text)
  to anon, authenticated;

-- 7) Support Team ki list. Logged out phone par account
-- detail kabhi wapas na jaye.
create function public.admin_phone_devices()
returns table (
  device_code text, device_name text, device_model text,
  ip_address text, user_id uuid, user_name text,
  user_email text, user_type text, registration_number bigint,
  updates_enabled boolean, app_version text, update_id text,
  runtime_version text, last_login_at timestamptz,
  is_logged_in boolean, logged_out_at timestamptz,
  first_seen_at timestamptz, last_seen_at timestamptz)
language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can see phone updates';
  end if;
  return query
    select d.device_code, d.device_name, d.device_model,
           d.ip_address,
           case when d.is_logged_in then d.user_id end,
           case when d.is_logged_in then d.user_name end,
           case when d.is_logged_in then d.user_email end,
           case when d.is_logged_in then d.user_type end,
           case
             when d.is_logged_in
                  and p.registration_number::text ~ '^[0-9]+$'
             then p.registration_number::text::bigint
           end,
           d.updates_enabled, d.app_version, d.update_id,
           d.runtime_version, d.last_login_at,
           d.is_logged_in, d.logged_out_at,
           d.first_seen_at, d.last_seen_at
    from public.phone_devices d
    left join public.profiles p
      on p.id = d.user_id and d.is_logged_in
    order by d.last_seen_at desc
    limit 1000;
end $$;

revoke all on function public.admin_phone_devices()
  from public, anon;
grant execute on function public.admin_phone_devices()
  to authenticated;

-- 8) Toggle ON/OFF sirf Support Team.
create function public.admin_set_phone_updates(
  p_device_code text, p_enabled boolean)
returns void
language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can change phone updates';
  end if;
  update public.phone_devices
    set updates_enabled = coalesce(p_enabled, false)
    where device_code = p_device_code;
end $$;

revoke all on function public.admin_set_phone_updates(text, boolean)
  from public, anon;
grant execute on function public.admin_set_phone_updates(text, boolean)
  to authenticated;

-- 9) Update All.
create function public.admin_publish_all_updates(
  p_manifest_id text)
returns void
language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can publish updates';
  end if;
  if p_manifest_id is null or length(p_manifest_id) < 8 then
    raise exception 'Wrong update';
  end if;
  update public.ota_publish
    set published_manifest_id = p_manifest_id,
        published_at = now()
    where id = true;
end $$;

revoke all on function public.admin_publish_all_updates(text)
  from public, anon;
grant execute on function public.admin_publish_all_updates(text)
  to authenticated;

create function public.admin_ota_published_id()
returns text
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_id text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can see phone updates';
  end if;
  select published_manifest_id into v_id
    from public.ota_publish where id = true;
  return v_id;
end $$;

revoke all on function public.admin_ota_published_id()
  from public, anon;
grant execute on function public.admin_ota_published_id()
  to authenticated;

-- 10) Toggle OFF par update kabhi nahi: sirf pakka haan.
create function public.phone_update_allowed(
  p_device_code text, p_manifest_id text)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_published text;
  v_enabled boolean;
begin
  select published_manifest_id into v_published
    from public.ota_publish where id = true;
  if v_published is not null and p_manifest_id is not null
     and v_published = p_manifest_id then
    return true;
  end if;
  if p_device_code is null or p_device_code !~ '^[0-9]{6}$' then
    return false;
  end if;
  select updates_enabled into v_enabled
    from public.phone_devices where device_code = p_device_code;
  return coalesce(v_enabled, false);
end $$;

revoke all on function public.phone_update_allowed(text, text)
  from public;
grant execute on function public.phone_update_allowed(text, text)
  to anon, authenticated;

commit;
