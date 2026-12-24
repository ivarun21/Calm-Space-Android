-- Admin self role switch permanent fix (24 Dec 2026).
-- Masla: Admin account khud ko Student bana liya, wapas Admin
-- nahi ban pa raha tha ("Role not changed"). Neeche jaane ka
-- raasta chalta tha, upar aane par purani paratein rok deti
-- thi: purana only_one_admin trigger (Admin ka type ADMIN se
-- alag ho hi nahi sakta tha), dusri ADMIN row par unique
-- index ki takkar, purana/void return wala RPC, aur profiles
-- par jami hui purani policy.
-- Ye ek file saari paratein sahi kram mein dobara lagati hai:
-- sirf wahi ek Admin account khud ka role badle (wapas Admin
-- samet), dusra Admin kabhi nahi, personal details sirf owner,
-- Expert block wala raasta waise ka waisa.

begin;

-- 1. Admin pehchan: type ADMIN ya wahi ek Admin account email
--    (profile + auth dono), panel-check role par bhi.
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = auth.uid()
      and (p.type::text = 'ADMIN'
        or (lower(coalesce(p.email, '')) = 'calmspaces.admin@sgtuniversity.org'
            and lower(coalesce(u.email, '')) = 'calmspaces.admin@sgtuniversity.org'))
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 2. Ek hi Admin: dusra koi ADMIN nahi ban sakta. Admin
--    account ka type badal sakta hai (panel check), par uski
--    pehchan (email, id, username, registration) band hai aur
--    woh delete nahi ho sakta.
create or replace function public.only_one_admin()
returns trigger
language plpgsql security definer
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
     and (lower(coalesce(new.email, ''))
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

-- 3. Guard: khud ka role sirf Admin account badle. Dusre ki
--    row mein Admin sirf type/block chhoo sakta hai, Expert
--    sirf Student/Peer ko block kar sakta hai. Dashboard/SQL
--    editor (auth.uid() null) sirf type/block aur Admin email
--    ki marammat kar sakta hai, personal details nahi.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_key text;
  v_caller_type text;
  v_auth_email text;
  v_admin_account boolean :=
    lower(coalesce(old.email, '')) = 'calmspaces.admin@sgtuniversity.org';
begin
  select lower(email) into v_auth_email
    from auth.users where id = old.id;

  if auth.uid() is not null and auth.uid() = old.id then
    if (new.type is distinct from old.type and not v_admin_account)
       or (new.email is distinct from old.email
           and not (lower(coalesce(new.email, ''))
                      = 'calmspaces.admin@sgtuniversity.org'
                    and coalesce(v_auth_email, '')
                      = 'calmspaces.admin@sgtuniversity.org'))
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

  for v_key in select jsonb_object_keys(v_new) loop
    if v_key not in ('type', 'is_admin_blocked', 'admin_blocked_at',
                     'admin_blocked_by', 'updated_at')
       and (v_new->v_key) is distinct from (v_old->v_key)
       and not (v_key = 'email' and auth.uid() is null
                and lower(coalesce(new.email, ''))
                      = 'calmspaces.admin@sgtuniversity.org'
                and coalesce(v_auth_email, '')
                      = 'calmspaces.admin@sgtuniversity.org') then
      raise exception 'PROFILE_DETAILS_ONLY_OWNER_CAN_CHANGE';
    end if;
  end loop;

  if auth.uid() is null then
    -- Dashboard marammat: type/block/email-fix chalega,
    -- personal details upar hi ruk chuki hain.
    return new;
  end if;

  if new.type is distinct from old.type
     and not public.is_admin() then
    raise exception 'Only an admin can change a user role or block';
  end if;

  if (coalesce(v_new->>'is_admin_blocked', '')
        is distinct from coalesce(v_old->>'is_admin_blocked', '')
      or coalesce(v_new->>'admin_blocked_at', '')
        is distinct from coalesce(v_old->>'admin_blocked_at', '')
      or coalesce(v_new->>'admin_blocked_by', '')
        is distinct from coalesce(v_old->>'admin_blocked_by', ''))
     and not public.is_admin() then
    -- Expert ka raasta: caller Expert ho aur target Student/Peer.
    select type::text into v_caller_type
      from public.profiles where id = auth.uid();
    if coalesce(v_caller_type, '') <> 'EXPERT'
       or coalesce(old.type::text, '') not in ('STUDENT', 'PEER') then
      raise exception 'Only an admin can change a user role or block';
    end if;
  end if;

  if v_admin_account
     and coalesce(v_new->>'is_admin_blocked', '')
         is distinct from coalesce(v_old->>'is_admin_blocked', '') then
    raise exception 'The Calm Space admin account cannot be blocked';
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

-- 4. Type guard dono: naya signup STUDENT, khud ka role sirf
--    Admin account, dusro ka sirf Admin, Admin row dusra
--    kabhi nahi badle.
create or replace function public.guard_profile_type()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and not public.is_admin() then
      new.type := 'STUDENT';
    elsif new.type::text not in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN') then
      new.type := 'STUDENT';
    end if;
    return new;
  end if;
  if new.type::text is distinct from old.type::text then
    if auth.uid() is null then return new; end if;
    if auth.uid() = old.id then
      if lower(coalesce(old.email, ''))
           <> 'calmspaces.admin@sgtuniversity.org' then
        raise exception 'You cannot change your own role';
      end if;
      return new;
    end if;
    if not public.is_admin() then
      raise exception 'Only an admin can change user roles';
    end if;
    if lower(coalesce(old.email, ''))
         = 'calmspaces.admin@sgtuniversity.org' then
      raise exception 'The admin account role cannot be changed here';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_type()
  from public, anon, authenticated;
drop trigger if exists guard_profile_type on public.profiles;
create trigger guard_profile_type
  before insert or update of type on public.profiles
  for each row execute function public.guard_profile_type();

create or replace function public.guard_profile_type_change()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.type is distinct from old.type and auth.uid() is not null then
    if auth.uid() = old.id then
      if lower(coalesce(old.email, ''))
           <> 'calmspaces.admin@sgtuniversity.org' then
        raise exception 'You cannot change your own role';
      end if;
    elsif not public.is_admin() then
      raise exception 'Only an admin can change a user role';
    elsif lower(coalesce(old.email, ''))
            = 'calmspaces.admin@sgtuniversity.org' then
      raise exception 'The admin account role cannot be changed here';
    end if;
    begin
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (auth.uid(), 'role.change', 'profiles', old.id::text,
              jsonb_build_object('from', old.type::text, 'to', new.type::text));
    exception when others then null;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_type_change()
  from public, anon, authenticated;
drop trigger if exists guard_profile_type_change on public.profiles;
create trigger guard_profile_type_change
  before update of type on public.profiles
  for each row execute function public.guard_profile_type_change();

-- 5. Profiles policy saaf: purani UPDATE paratein (restrictive
--    samet) aur "admins can ... any profile" wali khuli policy
--    hata kar sirf apni row + Admin role/block raasta.
alter table public.profiles enable row level security;
alter table public.profiles no force row level security;
grant select, insert, update, delete on table public.profiles
  to authenticated;
revoke all on table public.profiles from anon;
drop policy if exists "Admins can delete any profile" on public.profiles;
drop policy if exists "Admins can insert any profile" on public.profiles;
drop policy if exists "Admins can update any profile" on public.profiles;
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = 'profiles'
               and cmd in ('UPDATE', 'ALL')
  loop
    execute format('drop policy if exists %I on public.profiles',
                   pol.policyname);
  end loop;
end $$;
create policy "profiles_update_own_only" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
create policy "profiles_update_admin_role_block" on public.profiles
  for update to authenticated
  using (public.is_admin()
         and lower(coalesce(email, ''))
               <> 'calmspaces.admin@sgtuniversity.org')
  with check (public.is_admin()
         and lower(coalesce(email, ''))
               <> 'calmspaces.admin@sgtuniversity.org');

-- 6. Data marammat: dusri ADMIN row STUDENT (unique index ki
--    takkar khatm), Admin profile email auth email se mila do
--    (kisi aur row se takkar ho to chhodo, file nahi rukegi).
update public.profiles
   set type = 'STUDENT'
 where type::text = 'ADMIN'
   and lower(coalesce(email, ''))
       <> 'calmspaces.admin@sgtuniversity.org';

update public.profiles p
   set email = 'calmspaces.admin@sgtuniversity.org'
  from auth.users u
 where u.id = p.id
   and lower(coalesce(u.email, ''))
       = 'calmspaces.admin@sgtuniversity.org'
   and lower(coalesce(p.email, ''))
       <> 'calmspaces.admin@sgtuniversity.org'
   and not exists (
     select 1 from public.profiles q
      where q.id <> p.id
        and lower(coalesce(q.email, ''))
            = 'calmspaces.admin@sgtuniversity.org');

drop index if exists public.profiles_only_one_admin_idx;
create unique index profiles_only_one_admin_idx
  on public.profiles ((type::text))
  where type::text = 'ADMIN';

-- 7. Self switch RPC: purana return type alag ho to pehle drop,
--    phir sahi jsonb wala. Sirf wahi Admin account, wapas
--    ADMIN samet.
drop function if exists public.set_admin_account_role(text);
create function public.set_admin_account_role(new_type text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_auth_email text;
  v_profile_email text;
  v_saved text;
begin
  if auth.uid() is null
     or new_type not in ('ADMIN', 'EXPERT', 'PEER', 'STUDENT') then
    raise exception 'Role not allowed';
  end if;
  select lower(email) into v_auth_email
    from auth.users where id = auth.uid();
  select lower(email) into v_profile_email
    from public.profiles where id = auth.uid();
  if coalesce(v_auth_email, '')
       <> 'calmspaces.admin@sgtuniversity.org'
     or coalesce(v_profile_email, '')
       <> 'calmspaces.admin@sgtuniversity.org' then
    raise exception 'Only the Calm Space admin account can switch its own role';
  end if;
  execute format(
    'update public.profiles set type = %L where id = %L returning type::text',
    new_type, auth.uid())
    into v_saved;
  if v_saved is null or v_saved <> new_type then
    raise exception 'Role could not be saved';
  end if;
  return jsonb_build_object('id', auth.uid(), 'type', v_saved);
end;
$$;
revoke all on function public.set_admin_account_role(text)
  from public, anon;
grant execute on function public.set_admin_account_role(text)
  to authenticated;

-- 8. Dusro ka role RPC bhi pakka sahi roop mein (khud ka aur
--    Admin account ka role yahan se kabhi nahi).
drop function if exists public.admin_set_user_role(uuid, text);
create function public.admin_set_user_role(
  target_user_id uuid, new_type text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_target_email text;
  v_saved_type text;
begin
  if auth.uid() is null or target_user_id is null then
    raise exception 'Not allowed';
  end if;
  if new_type not in ('STUDENT', 'PEER', 'EXPERT') then
    raise exception 'Role not allowed';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'Admin cannot change their own role here';
  end if;
  if not public.is_admin() then
    raise exception 'Only admin can change user roles';
  end if;
  select lower(coalesce(email, '')) into v_target_email
    from public.profiles where id = target_user_id;
  if v_target_email is null then
    raise exception 'User not found';
  end if;
  if v_target_email = 'calmspaces.admin@sgtuniversity.org' then
    raise exception 'The admin account role cannot be changed here';
  end if;
  execute format(
    'update public.profiles set type = %L where id = %L returning type::text',
    new_type, target_user_id) into v_saved_type;
  if v_saved_type is null then
    raise exception 'User not found';
  end if;
  return jsonb_build_object('id', target_user_id, 'type', v_saved_type);
end;
$$;
revoke all on function public.admin_set_user_role(uuid, text)
  from public, anon;
grant execute on function public.admin_set_user_role(uuid, text)
  to authenticated;

commit;

-- Jaanch: Admin account ki row aur dono RPC maujood hain.
select p.email, p.type::text as type,
       to_regprocedure('public.set_admin_account_role(text)') is not null
         as self_switch_rpc,
       to_regprocedure('public.admin_set_user_role(uuid,text)') is not null
         as admin_role_rpc
  from public.profiles p
 where lower(coalesce(p.email, ''))
       = 'calmspaces.admin@sgtuniversity.org';
