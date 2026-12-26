-- Admin + profile sakht lock (20 Dec 2026, Varun ka order).
-- 1. Naya ADMIN koi nahi bana sakta, kitni bhi query laga le.
--    Sirf calmspaces.admin@sgtuniversity.org wala ek account ADMIN
--    rahega, aur uska auth email bhi wahi hona chahiye. Ek se
--    zyada ADMIN row database index se hi namumkin hai.
-- 2. Personal details (phone, registration, naam, DOB, course,
--    bio, photo, username) sirf user khud apne account se badlega.
--    Admin panel se bhi nahi, seedhi database query se bhi nahi.
--    Role Admin hi badlega, woh alag RPC se rahega. Block bhi
--    Admin RPC se rahega. Ye dono personal details nahi hain.
-- Seema: jiske paas Supabase dashboard ka poora access hai woh
-- trigger/index hata sakta hai. Isliye Supabase login sirf Varun
-- ke paas rahe, kisi aur ko kabhi na mile.

begin;

-- Pehle koi dusra ADMIN ho to STUDENT kar do (trigger lagne se pehle).
update public.profiles
   set type = 'STUDENT'
 where type::text = 'ADMIN'
   and lower(coalesce(email, ''))
       <> 'calmspaces.admin@sgtuniversity.org';

-- Ek hi ADMIN row, index se pakka.
create unique index if not exists profiles_only_one_admin_idx
  on public.profiles ((type::text))
  where type::text = 'ADMIN';

create or replace function public.only_one_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_auth_email text;
begin
  if tg_op = 'DELETE' then
    if lower(coalesce(old.email, ''))
       = 'calmspaces.admin@sgtuniversity.org'
       or old.type::text = 'ADMIN' then
      raise exception 'The Calm Space admin account cannot be deleted';
    end if;
    return old;
  end if;

  if new.type::text = 'ADMIN' then
    select lower(email) into v_auth_email
      from auth.users where id = new.id;
    if lower(coalesce(new.email, ''))
         <> 'calmspaces.admin@sgtuniversity.org'
       or coalesce(v_auth_email, '')
         <> 'calmspaces.admin@sgtuniversity.org' then
      raise exception 'Only the Calm Space admin account can be ADMIN';
    end if;
  end if;

  if tg_op = 'UPDATE'
     and lower(coalesce(old.email, ''))
         = 'calmspaces.admin@sgtuniversity.org'
     and (new.type::text <> 'ADMIN'
          or lower(coalesce(new.email, ''))
             <> 'calmspaces.admin@sgtuniversity.org'
          or new.id is distinct from old.id
          or new.username is distinct from old.username
          or new.registration_number
             is distinct from old.registration_number) then
    raise exception 'The Calm Space admin account cannot be changed';
  end if;

  return new;
end;
$$;
revoke all on function public.only_one_admin()
  from public, anon, authenticated;
drop trigger if exists only_one_admin on public.profiles;
create trigger only_one_admin
  before insert or update or delete on public.profiles
  for each row execute function public.only_one_admin();

-- Personal details sirf khud. Dusra caller (admin bhi, SQL editor
-- bhi jahan auth.uid() null hai) sirf type/block badal sakta hai,
-- woh bhi admin ho tab. Baaki har column badla to rukega.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_key text;
begin
  if auth.uid() is not null and auth.uid() = old.id then
    -- Khud ka account: personal details badal sakta hai, par role,
    -- email, id aur block nishaan nahi.
    if new.type is distinct from old.type
       or new.email is distinct from old.email
       or new.id is distinct from old.id
       or coalesce(v_new->>'is_admin_blocked', '')
          is distinct from coalesce(v_old->>'is_admin_blocked', '')
       or coalesce(v_new->>'admin_blocked_at', '')
          is distinct from coalesce(v_old->>'admin_blocked_at', '')
       or coalesce(v_new->>'admin_blocked_by', '')
          is distinct from coalesce(v_old->>'admin_blocked_by', '') then
      raise exception 'PROFILE_FIELD_NOT_EDITABLE';
    end if;
    return new;
  end if;

  -- Dusra caller: type/block ke alawa kuch nahi badlega.
  for v_key in select jsonb_object_keys(v_new) loop
    if v_key not in ('type', 'is_admin_blocked', 'admin_blocked_at',
                     'admin_blocked_by', 'updated_at')
       and (v_new->v_key) is distinct from (v_old->v_key) then
      raise exception 'PROFILE_DETAILS_ONLY_OWNER_CAN_CHANGE';
    end if;
  end loop;
  if (new.type is distinct from old.type
      or coalesce(v_new->>'is_admin_blocked', '')
         is distinct from coalesce(v_old->>'is_admin_blocked', ''))
     and (auth.uid() is null or not public.is_admin()) then
    raise exception 'Only an admin can change a user role or block';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_profile_privilege_escalation()
  from public, anon, authenticated;
drop trigger if exists profiles_privilege_guard on public.profiles;
create trigger profiles_privilege_guard
  before update on public.profiles
  for each row execute function public.prevent_profile_privilege_escalation();

-- RLS: profile update sirf apni row. Admin ki purani update policy
-- gayi; role/block security-definer RPC se chalte rahenge.
alter table public.profiles enable row level security;
revoke all on table public.profiles from anon;
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = 'profiles'
               and cmd = 'UPDATE'
  loop
    execute format('drop policy if exists %I on public.profiles',
                   pol.policyname);
  end loop;
end $$;
create policy "profiles_update_own_only" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

commit;
