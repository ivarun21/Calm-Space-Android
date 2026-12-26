-- Phone Updates toggle + version fix (Varun, 25 Dec 2026).
-- Toggle ek click me proper ON/OFF ho: Admin phone ka toggle
-- bhi jo set hai wahi rahe, heartbeat use khud ON na kare.
-- Version me phone par installed app ka version aaye: latest
-- download hai to latest, purana hai to purana (app bhejta hai).
-- Ye file purani phone wali files ke upar chalegi.

begin;

create table if not exists public.phone_devices (
  device_code text primary key,
  device_name text,
  ip_address text,
  user_id uuid,
  user_name text,
  user_email text,
  user_type text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

alter table public.phone_devices
  add column if not exists device_model text;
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

alter table public.phone_devices enable row level security;
revoke all on table public.phone_devices from anon, authenticated;

-- Login wale phone ki jaankari save karna (model ke saath).
-- Purani app (bina model wali) ke liye 2-wala raasta bhi hai.
drop function if exists public.record_phone_device(text, text);
drop function if exists public.record_phone_device(text, text, text);
create function public.record_phone_device(
  p_device_code text, p_device_name text,
  p_device_model text default null,
  p_app_version text default null,
  p_update_id text default null,
  p_runtime_version text default null,
  p_is_login boolean default false)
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
  insert into public.phone_devices (
    device_code, device_name, device_model, ip_address,
    user_id, user_name, user_email, user_type,
    updates_enabled, app_version, update_id, runtime_version,
    last_login_at, is_logged_in, logged_out_at, last_seen_at)
  values (
    p_device_code, left(coalesce(p_device_name, 'Phone'), 120),
    left(p_device_model, 120),
    v_ip, v_user, v_name, v_email, v_type,
    coalesce(v_type = 'ADMIN', false),
    left(p_app_version, 40), left(p_update_id, 80),
    left(p_runtime_version, 40), now(), true, null, now())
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
        -- Jo toggle set hai wahi rahe. Heartbeat ya Admin
        -- login toggle ko kabhi khud ON na kare, warna ek
        -- click me OFF hota hi nahi (Varun, 25 Dec 2026).
        updates_enabled = public.phone_devices.updates_enabled,
        app_version = coalesce(excluded.app_version,
                               public.phone_devices.app_version),
        update_id = coalesce(excluded.update_id,
                             public.phone_devices.update_id),
        runtime_version = coalesce(excluded.runtime_version,
                                   public.phone_devices.runtime_version),
        -- Login ka samay: login par, ya account badalne par.
        last_login_at = case
          when coalesce(p_is_login, false)
               or public.phone_devices.user_id is distinct from excluded.user_id
               or public.phone_devices.last_login_at is null
          then now()
          else public.phone_devices.last_login_at end,
        is_logged_in = true,
        logged_out_at = null,
        last_seen_at = now();
end $$;

revoke all on function public.record_phone_device(
  text, text, text, text, text, text, boolean)
  from public, anon;
grant execute on function public.record_phone_device(
  text, text, text, text, text, text, boolean)
  to authenticated;

-- Support Team ke liye: saare phone, model + toggle ke saath.
drop function if exists public.admin_phone_devices();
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
  -- Sirf login wale phone, ek hi list. Jo phone ek baar
  -- list me aa gaya woh kabhi nahi hatta: logout par sirf
  -- account hat-ta hai, phone ki row rehti hai.
  return query
    select d.device_code, d.device_name, d.device_model,
           d.ip_address, d.user_id, d.user_name, d.user_email,
           d.user_type, p.registration_number,
           d.updates_enabled, d.app_version, d.update_id,
           d.runtime_version, d.last_login_at,
           d.is_logged_in, d.logged_out_at,
           d.first_seen_at, d.last_seen_at
    from public.phone_devices d
    left join public.profiles p on p.id = d.user_id
    order by d.last_seen_at desc
    limit 1000;
end $$;

revoke all on function public.admin_phone_devices()
  from public, anon;
grant execute on function public.admin_phone_devices()
  to authenticated;

-- Ek device ka toggle ON/OFF (sirf Support Team).
create or replace function public.admin_set_phone_updates(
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


commit;
