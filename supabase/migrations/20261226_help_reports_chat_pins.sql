-- =====================================================================
-- Calm Space — Help Resolved + Reports fix + Chat Pins sync
-- 26 Dec 2026, Varun ki haan ke baad live chalana hai.
-- Shared DB (web app bhi yahi use karta hai): sirf naye column/table,
-- nayi policy aur fallback report ki copy. Koi data delete nahi hota.
-- Idempotent hai: dobara chalane par nuksan nahi.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) Help Resolved
-- Wajah: help table mein status column hi nahi tha (live jaanch
-- 26 Dec: column help.status does not exist), isliye Admin
-- "resolved" mark hi nahi kar sakta tha aur badge kul ginti tha.
-- Client taiyaar hai: column live hote hi Mark resolved button,
-- Resolved chip aur unresolved badge apne aap chalu ho jayenge.
-- ---------------------------------------------------------------------
alter table public.help
  add column if not exists status text not null default 'open';

update public.help
set status = 'open'
where status is null or status not in ('open', 'resolved');

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'help_status_check'
      and conrelid = 'public.help'::regclass
  ) then
    alter table public.help
      add constraint help_status_check
      check (status in ('open', 'resolved'));
  end if;
end $$;

create index if not exists help_status_created_idx
  on public.help (status, created_at desc);

-- Nayi help hamesha open se shuru ho, bhejne wala khud resolved
-- bankar na bhej sake (login screen se bina login bhi help jaati
-- hai, isliye insert wali purani permission ko haath nahi lagaya).
create or replace function public.help_force_open_on_insert()
returns trigger
language plpgsql
as $$
begin
  new.status := 'open';
  return new;
end;
$$;

drop trigger if exists help_force_open_on_insert on public.help;
create trigger help_force_open_on_insert
  before insert on public.help
  for each row execute function public.help_force_open_on_insert();

-- Status sirf Admin badle. Update ki grant sirf logged-in user ko;
-- asal rok policy hai: Admin ke alawa koi row update nahi kar sakta
-- is policy se. (Agar help par pehle se koi aur update policy hai
-- to use live jaanch mein dekhkar alag se band karna hoga —
-- verification query neeche hai.)
grant update on table public.help to authenticated;

drop policy if exists "help_update_admin" on public.help;
create policy "help_update_admin" on public.help
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 2) Reports asal wajah + purani fallback rows migrate
-- Wajah: content_reports table live hai, lekin ek hi cheez dobara
-- report karne par unique rule (reporter + type + target) se insert
-- fail hota tha aur report help table mein fallback bankar jaati
-- thi. Table/grant/policy pakki karke aur purani fallback rows ko
-- content_reports mein copy karke ye rasta band karna hai.
-- Copy ke baad fallback row delete NAHI hoti; uska status resolved
-- ho jata hai taaki woh Reports mein dobara na gine. Jo row parse
-- na ho ya reporter profile na mile, woh jaisi hai waisi rehti hai
-- aur Admin ko fallback se dikhti rehti hai.
-- ---------------------------------------------------------------------
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('post', 'comment', 'message', 'user')),
  target_id text not null check (char_length(target_id) between 1 and 100),
  reason text not null check (char_length(reason) between 1 and 100),
  status text not null default 'pending'
    check (status in ('pending', 'reviewed', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);

create index if not exists content_reports_status_created_idx
  on public.content_reports (status, created_at desc);

alter table public.content_reports enable row level security;
revoke all on table public.content_reports from anon;
grant select, insert, update on table public.content_reports to authenticated;

drop policy if exists "content_reports_insert_own" on public.content_reports;
create policy "content_reports_insert_own" on public.content_reports
  for insert to authenticated
  with check (reporter_id = auth.uid() and reported_user_id is distinct from auth.uid());

drop policy if exists "content_reports_select_own_or_admin" on public.content_reports;
create policy "content_reports_select_own_or_admin" on public.content_reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());

drop policy if exists "content_reports_update_admin" on public.content_reports;
create policy "content_reports_update_admin" on public.content_reports
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Purani fallback rows ki copy. Format:
-- [Content report] type=<type> target=<id> reported_user=<uuid|unknown>
-- reporter=<uuid> reason=<reason>
with parsed as (
  select
    h.id as help_id,
    h.created_at,
    m[1] as target_type,
    m[2] as target_id,
    case when m[3] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then m[3]::uuid end as reported_user_id,
    m[4]::uuid as reporter_id,
    left(trim(m[5]), 100) as reason
  from public.help h
  cross join lateral regexp_match(
    h.message,
    '^\[Content report\] type=(\S+) target=(\S+) reported_user=(\S+) reporter=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) reason=(.+)$'
  ) as m
  where h.message like '[Content report]%'
)
insert into public.content_reports
  (reporter_id, reported_user_id, target_type, target_id, reason, status, created_at)
select
  p.reporter_id,
  case when exists (select 1 from public.profiles pr where pr.id = p.reported_user_id)
        and p.reported_user_id is distinct from p.reporter_id
       then p.reported_user_id end,
  p.target_type,
  left(p.target_id, 100),
  p.reason,
  'pending',
  p.created_at
from parsed p
where p.target_type in ('post', 'comment', 'message', 'user')
  and exists (select 1 from public.profiles pr where pr.id = p.reporter_id)
on conflict (reporter_id, target_type, target_id) do nothing;

-- Jo fallback row copy ho gayi (ya pehle se content_reports mein
-- thi), use resolved mark karo taaki Reports/badge mein double
-- na gine. Row delete nahi hoti.
with parsed as (
  select
    h.id as help_id,
    m[1] as target_type,
    m[2] as target_id,
    m[4]::uuid as reporter_id
  from public.help h
  cross join lateral regexp_match(
    h.message,
    '^\[Content report\] type=(\S+) target=(\S+) reported_user=(\S+) reporter=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) reason=(.+)$'
  ) as m
  where h.message like '[Content report]%'
)
update public.help h
set status = 'resolved'
from parsed p
where h.id = p.help_id
  and exists (
    select 1 from public.content_reports cr
    where cr.reporter_id = p.reporter_id
      and cr.target_type = p.target_type
      and cr.target_id = left(p.target_id, 100)
  );

-- ---------------------------------------------------------------------
-- 3) Pin chats server sync
-- Wajah: pin sirf phone par tha, dusre phone par pin gayab.
-- Nayi chat_pins table: har user sirf apni rows dekhe/badle,
-- andar ki limit server par bhi pakki (screen par number kabhi
-- nahi dikhta). Client phone wali copy ko server se merge karega.
-- ---------------------------------------------------------------------
create table if not exists public.chat_pins (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  partner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, partner_id),
  constraint chat_pins_no_self check (owner_id <> partner_id)
);

create index if not exists chat_pins_owner_created_idx
  on public.chat_pins (owner_id, created_at);

alter table public.chat_pins enable row level security;
revoke all on table public.chat_pins from anon, authenticated;
grant select, insert, delete on table public.chat_pins to authenticated;

drop policy if exists "chat_pins_select_own" on public.chat_pins;
create policy "chat_pins_select_own" on public.chat_pins
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists "chat_pins_insert_own" on public.chat_pins;
create policy "chat_pins_insert_own" on public.chat_pins
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "chat_pins_delete_own" on public.chat_pins;
create policy "chat_pins_delete_own" on public.chat_pins
  for delete to authenticated using (owner_id = auth.uid());

-- Limit server par bhi: ek saath do insert aayein to bhi limit
-- na toote, isliye owner par lock lekar ginti hoti hai.
create or replace function public.chat_pins_enforce_limit()
returns trigger
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 0));
  if (select count(*) from public.chat_pins where owner_id = new.owner_id) >= 3 then
    raise exception 'chat pin limit reached' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists chat_pins_enforce_limit on public.chat_pins;
create trigger chat_pins_enforce_limit
  before insert on public.chat_pins
  for each row execute function public.chat_pins_enforce_limit();

-- Dusre phone par pin turant dikhe, isliye realtime mein shamil.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'chat_pins'
  ) then
    alter publication supabase_realtime add table public.chat_pins;
  end if;
end $$;

commit;

-- =====================================================================
-- Verification (live chalane ke baad ye alag se chalao)
-- =====================================================================
-- select column_name, data_type, column_default
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'help'
--   and column_name = 'status';
--
-- select status, count(*) from public.help group by status;
--
-- select policyname, cmd, roles, qual, with_check
-- from pg_policies
-- where schemaname = 'public'
--   and tablename in ('help', 'content_reports', 'chat_pins')
-- order by tablename, policyname;
--
-- select count(*) as fallback_rows_baaki
-- from public.help
-- where message like '[Content report]%'
--   and status <> 'resolved';
--
-- select count(*) as reports_pending
-- from public.content_reports where status = 'pending';
--
-- select to_regclass('public.chat_pins') as chat_pins_table;
