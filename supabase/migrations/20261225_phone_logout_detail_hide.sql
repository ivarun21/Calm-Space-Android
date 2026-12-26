-- Phone Updates: logout par account detail hat jaye,
-- phone name hand to hand update ho (Varun, 25 Dec 2026).
-- Logout ke baad list me naam/email/registration nahi
-- dikhna chahiye. Phone list me hamesha rahega, sirf
-- account hat-ta hai. User phone ka naam badle to har
-- heartbeat (30 second) par naya naam yahan aa jata hai.
-- Ye file purani phone wali files ke upar chalegi.

begin;

-- Logout: account ki saari detail saaf.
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
        user_type = null
    where device_code = p_device_code;
end $$;

revoke all on function public.mark_phone_logged_out(text)
  from public;
grant execute on function public.mark_phone_logged_out(text)
  to anon, authenticated;

-- Jo phone pehle se logged out hai, uski purani detail
-- bhi abhi saaf kar do, taaki list sahi dikhe.
update public.phone_devices
  set user_id = null, user_name = null,
      user_email = null, user_type = null
  where is_logged_in = false;

-- Support Team ki list: logged out phone par account
-- detail kabhi wapas hi na jaye, chahe purani row me
-- kuch pada ho. Phone name/model/version waise hi.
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
  return query
    select d.device_code, d.device_name, d.device_model,
           d.ip_address,
           case when d.is_logged_in then d.user_id end,
           case when d.is_logged_in then d.user_name end,
           case when d.is_logged_in then d.user_email end,
           case when d.is_logged_in then d.user_type end,
           case when d.is_logged_in then p.registration_number end,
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

commit;
