-- Admin role/block privacy fix (21 Dec 2026, Varun ki ijaazat).
-- Sirf do kaam khulenge: dusre user ka type aur block. Baaki
-- privacy waise hi: personal details sirf owner, Admin row safe,
-- dusra Admin kabhi nahi.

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

-- 2. Privacy RLS mein sirf Admin ke liye dusri row update ka
--    raasta. Kaunsi column badlegi ye guard trigger (neeche)
--    tay karta hai: sirf type/block, personal details kabhi nahi.
--    Admin wali row is policy se bhi nahi chhooi ja sakti.
alter table public.profiles enable row level security;
drop policy if exists "profiles_update_admin_role_block" on public.profiles;
create policy "profiles_update_admin_role_block" on public.profiles
  for update to authenticated
  using (public.is_admin()
         and lower(coalesce(email, '')) <> 'calmspaces.admin@sgtuniversity.org')
  with check (public.is_admin()
         and lower(coalesce(email, '')) <> 'calmspaces.admin@sgtuniversity.org');

-- 3. Guard: dusre ki row mein Admin sirf type/block column
--    chhoo sakta hai. updated_at system column hai, woh chale.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_key text;
  v_admin_account boolean :=
    lower(coalesce(old.email, '')) = 'calmspaces.admin@sgtuniversity.org';
begin
  if auth.uid() is not null and auth.uid() = old.id then
    if (new.type is distinct from old.type and not v_admin_account)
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

  for v_key in select jsonb_object_keys(v_new) loop
    if v_key not in ('type', 'is_admin_blocked', 'admin_blocked_at',
                     'admin_blocked_by', 'updated_at')
       and (v_new->v_key) is distinct from (v_old->v_key) then
      raise exception 'PROFILE_DETAILS_ONLY_OWNER_CAN_CHANGE';
    end if;
  end loop;

  if (new.type is distinct from old.type
      or coalesce(v_new->>'is_admin_blocked', '')
         is distinct from coalesce(v_old->>'is_admin_blocked', '')
      or coalesce(v_new->>'admin_blocked_at', '')
         is distinct from coalesce(v_old->>'admin_blocked_at', '')
      or coalesce(v_new->>'admin_blocked_by', '')
         is distinct from coalesce(v_old->>'admin_blocked_by', ''))
     and (auth.uid() is null or not public.is_admin()) then
    raise exception 'Only an admin can change a user role or block';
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

-- 4. Role RPC: save hua type wapas, 0 row par saaf error.
create or replace function public.admin_set_user_role(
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
revoke all on function public.admin_set_user_role(uuid, text) from public, anon;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;

-- 5. Block RPC: session khatm fail ho to bhi block save rahe.
create or replace function public.admin_set_user_block(
  target_user_id uuid, blocked boolean)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_target_email text;
  v_target_type text;
  v_rows integer;
begin
  if auth.uid() is null or target_user_id is null or blocked is null then
    raise exception 'Not allowed';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'Admin cannot block themselves';
  end if;
  if not public.is_admin() then
    raise exception 'Only admin can block a user this way';
  end if;
  select lower(coalesce(email, '')), type::text
    into v_target_email, v_target_type
    from public.profiles where id = target_user_id;
  if v_target_email is null then
    raise exception 'User not found';
  end if;
  if v_target_email = 'calmspaces.admin@sgtuniversity.org'
     or v_target_type = 'ADMIN' then
    raise exception 'The admin account cannot be blocked';
  end if;

  if blocked then
    update public.profiles
       set is_admin_blocked = true,
           admin_blocked_at = now(),
           admin_blocked_by = auth.uid()
     where id = target_user_id;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'User not found';
    end if;
    begin
      insert into public.user_blocks (blocker_id, blocked_id)
      values (auth.uid(), target_user_id)
      on conflict (blocker_id, blocked_id) do nothing;
    exception when others then null;
    end;
    begin
      perform public.kill_user_sessions(target_user_id);
    exception when others then null;
    end;
  else
    begin
      delete from public.user_blocks
       where blocker_id = auth.uid() and blocked_id = target_user_id;
    exception when others then null;
    end;
    if not exists (
      select 1 from public.user_blocks b
      join public.profiles a on a.id = b.blocker_id
      where b.blocked_id = target_user_id
        and (a.type::text = 'ADMIN'
             or lower(coalesce(a.email, '')) =
                   'calmspaces.admin@sgtuniversity.org')
    ) then
      update public.profiles
         set is_admin_blocked = false,
             admin_blocked_at = null,
             admin_blocked_by = null
       where id = target_user_id;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'User not found';
      end if;
    end if;
  end if;
  return blocked;
end;
$$;
revoke all on function public.admin_set_user_block(uuid, boolean) from public, anon;
grant execute on function public.admin_set_user_block(uuid, boolean) to authenticated;

commit;
