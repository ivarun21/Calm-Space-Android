-- Phone Updates (Varun, 25 Dec 2026).
-- Jo bhi login kare, us phone ka naam, IP address, phone ka
-- code aur kaunsa account login hai — ye sab Support Team ke
-- Moderation > Phone Updates tab me dikhta hai. Code system
-- aam user ko kahin nahi dikhta.
-- App har minute heartbeat ke saath phone ki jaankari bhejta
-- hai; IP address server khud request se pakadta hai.
--
-- Varun ki haan ke bina live par mat lagao.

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

create index if not exists phone_devices_last_seen_idx
  on public.phone_devices (last_seen_at desc);

alter table public.phone_devices enable row level security;
revoke all on table public.phone_devices from anon, authenticated;
-- Table seedha kisi ko nahi milti: likhna aur padhna sirf
-- neeche wale functions se hota hai.

-- Login wale phone ki jaankari save karna. Account login wala
-- khud pakda jata hai, IP address request ke header se.
create or replace function public.record_phone_device(
  p_device_code text, p_device_name text)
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
    device_code, device_name, ip_address,
    user_id, user_name, user_email, user_type, last_seen_at)
  values (
    p_device_code, left(coalesce(p_device_name, 'Phone'), 120),
    v_ip, v_user, v_name, v_email, v_type, now())
  on conflict (device_code) do update
    set device_name = excluded.device_name,
        ip_address = coalesce(excluded.ip_address,
                              public.phone_devices.ip_address),
        user_id = excluded.user_id,
        user_name = excluded.user_name,
        user_email = excluded.user_email,
        user_type = excluded.user_type,
        last_seen_at = now();
end $$;

revoke all on function public.record_phone_device(text, text)
  from public, anon;
grant execute on function public.record_phone_device(text, text)
  to authenticated;

-- Support Team ke liye: saare phone, jo abhi online hain woh
-- sabse upar (last_seen_at ke hisaab se).
create or replace function public.admin_phone_devices()
returns table (
  device_code text, device_name text, ip_address text,
  user_name text, user_email text, user_type text,
  first_seen_at timestamptz, last_seen_at timestamptz)
language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only the support team can see phone updates';
  end if;
  return query
    select d.device_code, d.device_name, d.ip_address,
           d.user_name, d.user_email, d.user_type,
           d.first_seen_at, d.last_seen_at
    from public.phone_devices d
    order by d.last_seen_at desc
    limit 500;
end $$;

revoke all on function public.admin_phone_devices()
  from public, anon;
grant execute on function public.admin_phone_devices()
  to authenticated;

commit;
