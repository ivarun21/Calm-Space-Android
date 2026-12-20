-- Profiles privacy + session-complete announcement guard (20 Dec 2026).
-- Varun approved live apply on 20 Dec 2026.
--
-- 1. profiles SELECT: own row or admin only. Other users are read
--    through public_profiles (no email/phone/DOB). The view gains
--    public_key (public by design) so message encryption keeps
--    working after the table policy tightens.
-- 2. get_author_details(uuid): expert/admin-only author detail for
--    the community popup, replacing the direct profiles read.
-- 3. Session-complete text can never become an announcement row,
--    enforced in the database, not only in the app.

begin;

-- ------------------------------------------------------------------
-- 1. Public view with public_key appended last (CREATE OR REPLACE
--    VIEW can only append columns).
-- ------------------------------------------------------------------
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists public_key text;

create or replace view public.public_profiles as
  select id, name, username, type, registration_number, course,
         profile_picture_index, bio, public_key
  from public.profiles;

revoke all on public.public_profiles from public, anon;
grant select on public.public_profiles to authenticated;

-- ------------------------------------------------------------------
-- 2. Expert/admin author detail RPC (security definer, role-checked
--    inside; students/peers get no rows).
-- ------------------------------------------------------------------
create or replace function public.get_author_details(author_id uuid)
returns table (
  id uuid,
  name text,
  username text,
  type text,
  registration_number text,
  email text,
  phone_number text,
  course text,
  bio text,
  profile_picture_index text
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select p.id, p.name, p.username, p.type::text,
         p.registration_number::text, p.email, p.phone_number::text,
         p.course::text, p.bio, p.profile_picture_index::text
    from public.profiles p
   where p.id = author_id
     and public.is_expert_or_admin();
$$;
revoke all on function public.get_author_details(uuid) from public, anon;
grant execute on function public.get_author_details(uuid) to authenticated;

-- ------------------------------------------------------------------
-- 3. Tighten profiles SELECT: drop every existing SELECT policy
--    (including the old using(true) one), then own-or-admin only.
--    INSERT/UPDATE/DELETE policies are untouched.
-- ------------------------------------------------------------------
alter table public.profiles enable row level security;
revoke all on table public.profiles from anon;
grant select, insert, update, delete on table public.profiles to authenticated;

do $$
declare pol record;
begin
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = 'profiles'
               and cmd = 'SELECT'
  loop
    execute format('drop policy if exists %I on public.profiles', pol.policyname);
  end loop;
end $$;

create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());

-- ------------------------------------------------------------------
-- 4. Session-complete is not an announcement (database guard).
--    Same wording rule as lib/announcements.ts.
-- ------------------------------------------------------------------
create or replace function public.guard_session_complete_announcement()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_text text := lower(coalesce(new.title, '') || ' ' || coalesce(new.message, ''));
begin
  if v_text ~ '\m(consultation|session)\M[^.]{0,80}\m(completed|complete)\M'
     or v_text ~ '\m(completed|complete)\M[^.]{0,80}\m(consultation|session)\M' then
    raise exception 'Session completion is not an announcement';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_session_complete_announcement()
  from public, anon, authenticated;

drop trigger if exists guard_session_complete_announcement
  on public.notifications;
create trigger guard_session_complete_announcement
  before insert or update on public.notifications
  for each row execute function public.guard_session_complete_announcement();

commit;
