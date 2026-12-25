-- Phone Updates toggle + Update All (Varun, 25 Dec 2026).
-- Har device ka model naam aur login account Moderation >
-- Phone Updates me dikhta hai. Har device par Toggle ON/OFF:
-- ON wale phone ko hi naya update milega, OFF wale ko nahi.
-- "Update All" dabane par wahi (us samay ka) update sabke
-- liye khul jata hai; uske baad ki nayi push phir sirf ON
-- wale phone ko jayegi, jab tak dobara Update All na dabaye.
-- Search model ya account naam se hota hai taaki same model
-- ke kai phone me mismatch na ho.
--
-- Ye file akeli kaafi hai (20261225_phone_devices.sql ke
-- upar bhi chalegi, uske bina bhi).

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

create index if not exists phone_devices_last_seen_idx
  on public.phone_devices (last_seen_at desc);

alter table public.phone_devices enable row level security;
revoke all on table public.phone_devices from anon, authenticated;

-- Support Team ke apne phone ka toggle khud ON rahe, taaki
-- unka update kabhi na ruke.
update public.phone_devices
  set updates_enabled = true
  where user_type = 'ADMIN';

-- Update All ki haalat: kis update ko sabke liye khola gaya.
create table if not exists public.ota_publish (
  id boolean primary key default true check (id),
  published_manifest_id text,
  published_at timestamptz
);
insert into public.ota_publish (id) values (true)
  on conflict (id) do nothing;
alter table public.ota_publish enable row level security;
revoke all on table public.ota_publish from anon, authenticated;

-- Login wale phone ki jaankari save karna (model ke saath).
-- Purani app (bina model wali) ke liye 2-wala raasta bhi hai.
create or replace function public.record_phone_device(
  p_device_code text, p_device_name text, p_device_model text)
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
    updates_enabled, last_seen_at)
  values (
    p_device_code, left(coalesce(p_device_name, 'Phone'), 120),
    left(p_device_model, 120),
    v_ip, v_user, v_name, v_email, v_type,
    coalesce(v_type = 'ADMIN', false), now())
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
        -- Admin login ho to toggle khud ON; warna jo set hai
        -- wahi rahe, heartbeat toggle ko kabhi na badle.
        updates_enabled = public.phone_devices.updates_enabled
                          or coalesce(excluded.user_type = 'ADMIN', false),
        last_seen_at = now();
end $$;

revoke all on function public.record_phone_device(text, text, text)
  from public, anon;
grant execute on function public.record_phone_device(text, text, text)
  to authenticated;

create or replace function public.record_phone_device(
  p_device_code text, p_device_name text)
returns void
language sql security definer
set search_path = public, pg_temp as $$
  select public.record_phone_device(p_device_code, p_device_name, null);
$$;

revoke all on function public.record_phone_device(text, text)
  from public, anon;
grant execute on function public.record_phone_device(text, text)
  to authenticated;

-- Support Team ke liye: saare phone, model + toggle ke saath.
drop function if exists public.admin_phone_devices();
create function public.admin_phone_devices()
returns table (
  device_code text, device_name text, device_model text,
  ip_address text, user_name text, user_email text,
  user_type text, updates_enabled boolean,
  first_seen_at timestamptz, last_seen_at timestamptz)
language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can see phone updates';
  end if;
  return query
    select d.device_code, d.device_name, d.device_model,
           d.ip_address, d.user_name, d.user_email,
           d.user_type, d.updates_enabled,
           d.first_seen_at, d.last_seen_at
    from public.phone_devices d
    order by d.last_seen_at desc
    limit 500;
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

-- Update All: us samay ka update sabke liye khol do.
create or replace function public.admin_publish_all_updates(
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

create or replace function public.admin_ota_published_id()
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

-- Phone khud poochta hai: ye update mujhe milega ya nahi?
-- Update All se khula ho to sabko, warna sirf toggle ON wale
-- ko. Jawab sirf haan/na hai, list kisi ko nahi milti.
create or replace function public.phone_update_allowed(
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
  select updates_enabled into v_enabled
    from public.phone_devices where device_code = p_device_code;
  return coalesce(v_enabled, false);
end $$;

revoke all on function public.phone_update_allowed(text, text)
  from public;
grant execute on function public.phone_update_allowed(text, text)
  to anon, authenticated;

commit;
