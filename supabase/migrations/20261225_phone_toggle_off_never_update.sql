-- Toggle OFF par update kabhi nahi (Varun, 25 Dec 2026).
-- Dikkat: toggle OFF tha phir bhi phone me update aa gaya.
-- Wajah do thi: (1) app khulte hi native update check JS wale
-- toggle rule se pehle chal jata tha, (2) server se jawab na
-- mile to app update jaane deta tha. App wala fix JS me gaya
-- hai; ye SQL server wala hissa pakka karta hai taaki
-- ota-manifest function aur app dono ko sahi jawab mile.
-- Ye file akeli kaafi hai aur dobara chalane par bhi surakshit
-- hai: kisi ka toggle ON/OFF nahi badalta.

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
  add column if not exists updates_enabled boolean not null default false;

alter table public.phone_devices enable row level security;
revoke all on table public.phone_devices from anon, authenticated;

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

-- Phone/server khud poochhta hai: ye update is phone ko
-- milega ya nahi? Update All se khula ho to sabko, warna
-- sirf toggle ON wale ko. Phone list me hi na ho, code galat
-- ho, ya toggle OFF ho — jawab naa. Jawab sirf haan/na hai,
-- list kisi ko nahi milti.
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
