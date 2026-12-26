-- Admin role/block permanent fix (21 Dec 2026).
-- Wajah: profiles par saalon ki rok-paratein (purani restrictive
-- policy, purane guard trigger, force RLS) ek ke upar ek jami
-- hain. Admin ka role/block RPC unmein se kisi ek par ruk jata
-- tha, app optimistic badlaav wapas palat deta tha.
-- Ye file saari paratein saaf karke sirf sahi niyam dobara
-- lagati hai: role/block sirf asli Admin, personal details sirf
-- owner, Admin row safe, dusra Admin kabhi nahi.

begin;

-- 1. Block wale khaane pakke.
alter table public.profiles
  add column if not exists is_admin_blocked boolean not null default false;
alter table public.profiles
  add column if not exists admin_blocked_at timestamptz;
alter table public.profiles
  add column if not exists admin_blocked_by uuid;

-- 2. Admin pehchan: type ADMIN ya wahi ek Admin account
--    (profile + auth email dono).
create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = auth.uid()
      and (p.type::text = 'ADMIN'
        or (lower(coalesce(p.email,'')) = 'calmspaces.admin@sgtuniversity.org'
            and lower(coalesce(u.email,'')) = 'calmspaces.admin@sgtuniversity.org'))
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 3. Security-definer RPC ko RLS ki purani parat na roke.
alter table public.profiles enable row level security;
alter table public.profiles no force row level security;
grant select, insert, update, delete on table public.profiles to authenticated;
revoke all on table public.profiles from anon;

-- 4. Profiles UPDATE ki saari purani policy (restrictive samet)
--    hata kar sirf do sahi policy: apni row, aur Admin ka
--    role/block raasta (Admin row isse bhi nahi chhooi ja sakti).
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = 'profiles'
               and cmd in ('UPDATE', 'ALL')
  loop
    execute format('drop policy if exists %I on public.profiles', pol.policyname);
  end loop;
end $$;
create policy "profiles_update_own_only" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
create policy "profiles_update_admin_role_block" on public.profiles
  for update to authenticated
  using (public.is_admin()
         and lower(coalesce(email,'')) <> 'calmspaces.admin@sgtuniversity.org')
  with check (public.is_admin()
         and lower(coalesce(email,'')) <> 'calmspaces.admin@sgtuniversity.org');

-- 5. Guard trigger dobara sahi roop mein. Dusre ki row mein
--    Admin sirf type/block chhoo sakta hai.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_key text;
  v_admin_account boolean :=
    lower(coalesce(old.email,'')) = 'calmspaces.admin@sgtuniversity.org';
begin
  if auth.uid() is not null and auth.uid() = old.id then
    if (new.type is distinct from old.type and not v_admin_account)
       or new.email is distinct from old.email
       or new.id is distinct from old.id
       or coalesce(v_new->>'is_admin_blocked','') is distinct from coalesce(v_old->>'is_admin_blocked','')
       or coalesce(v_new->>'admin_blocked_at','') is distinct from coalesce(v_old->>'admin_blocked_at','')
       or coalesce(v_new->>'admin_blocked_by','') is distinct from coalesce(v_old->>'admin_blocked_by','') then
      raise exception 'PROFILE_FIELD_NOT_EDITABLE';
    end if;
    return new;
  end if;
  for v_key in select jsonb_object_keys(v_new) loop
    if v_key not in ('type','is_admin_blocked','admin_blocked_at','admin_blocked_by','updated_at')
       and (v_new->v_key) is distinct from (v_old->v_key) then
      raise exception 'PROFILE_DETAILS_ONLY_OWNER_CAN_CHANGE';
    end if;
  end loop;
  if (new.type is distinct from old.type
      or coalesce(v_new->>'is_admin_blocked','') is distinct from coalesce(v_old->>'is_admin_blocked','')
      or coalesce(v_new->>'admin_blocked_at','') is distinct from coalesce(v_old->>'admin_blocked_at','')
      or coalesce(v_new->>'admin_blocked_by','') is distinct from coalesce(v_old->>'admin_blocked_by',''))
     and (auth.uid() is null or not public.is_admin()) then
    raise exception 'Only an admin can change a user role or block';
  end if;
  if v_admin_account
     and coalesce(v_new->>'is_admin_blocked','') is distinct from coalesce(v_old->>'is_admin_blocked','') then
    raise exception 'The Calm Space admin account cannot be blocked';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_profile_privilege_escalation() from public, anon, authenticated;
drop trigger if exists profiles_privilege_guard on public.profiles;
create trigger profiles_privilege_guard before update on public.profiles
  for each row execute function public.prevent_profile_privilege_escalation();

create or replace function public.guard_profile_type()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and not public.is_admin() then
      new.type := 'STUDENT';
    elsif new.type::text not in ('STUDENT','PEER','EXPERT','ADMIN') then
      new.type := 'STUDENT';
    end if;
    return new;
  end if;
  if new.type::text is distinct from old.type::text then
    if auth.uid() is null then return new; end if;
    if auth.uid() = old.id then
      if lower(coalesce(old.email,'')) <> 'calmspaces.admin@sgtuniversity.org' then
        raise exception 'You cannot change your own role';
      end if;
      return new;
    end if;
    if not public.is_admin() then
      raise exception 'Only an admin can change user roles';
    end if;
    if lower(coalesce(old.email,'')) = 'calmspaces.admin@sgtuniversity.org' then
      raise exception 'The admin account role cannot be changed here';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_type() from public, anon, authenticated;
drop trigger if exists guard_profile_type on public.profiles;
create trigger guard_profile_type before insert or update of type on public.profiles
  for each row execute function public.guard_profile_type();

create or replace function public.guard_profile_type_change()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if new.type is distinct from old.type and auth.uid() is not null then
    if auth.uid() = old.id then
      if lower(coalesce(old.email,'')) <> 'calmspaces.admin@sgtuniversity.org' then
        raise exception 'You cannot change your own role';
      end if;
    elsif not public.is_admin() then
      raise exception 'Only an admin can change a user role';
    elsif lower(coalesce(old.email,'')) = 'calmspaces.admin@sgtuniversity.org' then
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
revoke all on function public.guard_profile_type_change() from public, anon, authenticated;
drop trigger if exists guard_profile_type_change on public.profiles;
create trigger guard_profile_type_change before update of type on public.profiles
  for each row execute function public.guard_profile_type_change();

-- 6. Session khatm karna (block par).
create or replace function public.kill_user_sessions(p_target uuid)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp as $$
begin
  begin
    delete from auth.refresh_tokens where user_id::text = p_target::text;
  exception when others then null;
  end;
  begin
    delete from auth.sessions where user_id = p_target;
  exception when others then null;
  end;
end;
$$;
revoke all on function public.kill_user_sessions(uuid) from public, anon, authenticated;

-- 7. user_blocks table + policy pakki (blocked list yahin se aati hai).
create table if not exists public.user_blocks (
  blocker_id uuid not null,
  blocked_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
alter table public.user_blocks enable row level security;
alter table public.user_blocks no force row level security;
grant select, insert, delete on table public.user_blocks to authenticated;
revoke all on table public.user_blocks from anon;
drop policy if exists "user_blocks_select_own" on public.user_blocks;
create policy "user_blocks_select_own" on public.user_blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
drop policy if exists "user_blocks_insert_own" on public.user_blocks;
create policy "user_blocks_insert_own" on public.user_blocks
  for insert to authenticated with check (blocker_id = (select auth.uid()));
drop policy if exists "user_blocks_delete_own" on public.user_blocks;
create policy "user_blocks_delete_own" on public.user_blocks
  for delete to authenticated using (blocker_id = (select auth.uid()));

-- 8. Role RPC: save karke dobara padhkar pakka jawab.
create or replace function public.admin_set_user_role(target_user_id uuid, new_type text)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_target_email text; v_saved_type text;
begin
  if auth.uid() is null or target_user_id is null then raise exception 'Not allowed'; end if;
  if new_type not in ('STUDENT','PEER','EXPERT') then raise exception 'Role not allowed'; end if;
  if target_user_id = auth.uid() then raise exception 'Admin cannot change their own role here'; end if;
  if not public.is_admin() then raise exception 'Only admin can change user roles'; end if;
  select lower(coalesce(email,'')) into v_target_email from public.profiles where id = target_user_id;
  if v_target_email is null then raise exception 'User not found'; end if;
  if v_target_email = 'calmspaces.admin@sgtuniversity.org' then
    raise exception 'The admin account role cannot be changed here';
  end if;
  execute format('update public.profiles set type = %L where id = %L returning type::text',
    new_type, target_user_id) into v_saved_type;
  if v_saved_type is distinct from new_type then
    raise exception 'Role change could not be saved';
  end if;
  return jsonb_build_object('id', target_user_id, 'type', v_saved_type);
end;
$$;
revoke all on function public.admin_set_user_role(uuid,text) from public, anon;
grant execute on function public.admin_set_user_role(uuid,text) to authenticated;

-- 9. Block RPC: save karke dobara padhkar pakka jawab.
create or replace function public.admin_set_user_block(target_user_id uuid, blocked boolean)
returns boolean language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_target_email text; v_target_type text; v_rows integer; v_saved boolean;
begin
  if auth.uid() is null or target_user_id is null or blocked is null then raise exception 'Not allowed'; end if;
  if target_user_id = auth.uid() then raise exception 'Admin cannot block themselves'; end if;
  if not public.is_admin() then raise exception 'Only admin can block a user this way'; end if;
  select lower(coalesce(email,'')), type::text into v_target_email, v_target_type
    from public.profiles where id = target_user_id;
  if v_target_email is null then raise exception 'User not found'; end if;
  if v_target_email = 'calmspaces.admin@sgtuniversity.org' or v_target_type = 'ADMIN' then
    raise exception 'The admin account cannot be blocked';
  end if;
  if blocked then
    update public.profiles set is_admin_blocked = true, admin_blocked_at = now(),
      admin_blocked_by = auth.uid() where id = target_user_id;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'User not found'; end if;
    insert into public.user_blocks (blocker_id, blocked_id)
    values (auth.uid(), target_user_id)
    on conflict (blocker_id, blocked_id) do nothing;
    begin
      perform public.kill_user_sessions(target_user_id);
    exception when others then null;
    end;
  else
    delete from public.user_blocks
     where blocker_id = auth.uid() and blocked_id = target_user_id;
    if not exists (
      select 1 from public.user_blocks b
      join public.profiles a on a.id = b.blocker_id
      where b.blocked_id = target_user_id
        and (a.type::text = 'ADMIN'
             or lower(coalesce(a.email,'')) = 'calmspaces.admin@sgtuniversity.org')
    ) then
      update public.profiles set is_admin_blocked = false, admin_blocked_at = null,
        admin_blocked_by = null where id = target_user_id;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then raise exception 'User not found'; end if;
    end if;
  end if;
  select is_admin_blocked into v_saved from public.profiles where id = target_user_id;
  if v_saved is distinct from blocked then
    raise exception 'Block change could not be saved';
  end if;
  return v_saved;
end;
$$;
revoke all on function public.admin_set_user_block(uuid,boolean) from public, anon;
grant execute on function public.admin_set_user_block(uuid,boolean) to authenticated;

commit;
