-- Phone Updates duplicate + session (Varun, 25 Dec 2026).
-- App delete karke dobara download karne par same phone ki
-- duplicate entry ban jati thi, kyunki phone code phone ke
-- andar tha aur delete ke saath ud gaya. Ab phone ki stable
-- pehchan (hash) se wahi ek entry taaza hoti hai, naya phone
-- naam dikhta hai, toggle bacha rehta hai.
-- Session token: har login ka token hash; logout par token
-- aur account detail delete. App delete par token phone se
-- ud jata hai, dobara download par nayi entry nahi, wahi
-- entry naye token ke saath jud jati hai.
-- Ye file purani phone wali files ke upar chalegi.

begin;

alter table public.phone_devices
  add column if not exists stable_id text;
alter table public.phone_devices
  add column if not exists session_token text;

create unique index if not exists phone_devices_stable_id_key
  on public.phone_devices (stable_id)
  where stable_id is not null;

-- Abhi padi duplicate entry saaf: same account, same model,
-- same phone naam wali purani entry hatao, sabse taaza rakho,
-- toggle ON tha to taaza par bhi ON kar do.
with ranked as (
  select device_code,
         row_number() over (
           partition by user_id, device_model, device_name
           order by last_seen_at desc) as rn,
         bool_or(updates_enabled) over (
           partition by user_id, device_model, device_name) as any_on
  from public.phone_devices
  where user_id is not null
)
update public.phone_devices d
  set updates_enabled = true
  from ranked r
  where d.device_code = r.device_code and r.rn = 1 and r.any_on;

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

drop function if exists public.record_phone_device(
  text, text, text, text, text, text, boolean);
drop function if exists public.record_phone_device(text, text);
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
    select bool_or(updates_enabled) into v_old_enabled
      from public.phone_devices
      where stable_id = p_stable_id;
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
    set -- Phone naam user badle to hand to hand naya naam.
        device_name = excluded.device_name,
        device_model = coalesce(excluded.device_model,
                                public.phone_devices.device_model),
        ip_address = coalesce(excluded.ip_address,
                              public.phone_devices.ip_address),
        user_id = excluded.user_id,
        user_name = excluded.user_name,
        user_email = excluded.user_email,
        user_type = excluded.user_type,
        updates_enabled = public.phone_devices.updates_enabled
                          or coalesce(v_old_enabled, false),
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

-- Logout: account detail aur session token delete.
create or replace function public.mark_phone_logged_out(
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

commit;
