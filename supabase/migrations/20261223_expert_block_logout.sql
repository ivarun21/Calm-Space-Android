-- Expert block = account block (23 Dec 2026, Varun ka niyam).
--
-- Pehle Expert ka block sirf personal block tha: user_blocks row
-- banti thi, message band hote the, lekin user app me rehta tha
-- aur login bhi kar pata tha. Sirf Support Team (Admin) ke block
-- par auto logout + login band hota tha.
--
-- Ab Expert kisi Student ya Peer ko block kare to wahi account
-- block lagega: is_admin_blocked flag (andar ka purana naam),
-- saare session khatm, app khula ho to auto logout, aur unblock
-- tak login par "Your account is blocked. Please contact the
-- Support Team." Expert kisi Expert/Admin ko block kare to woh
-- personal block hi rahega. Student/Peer ka block bhi personal
-- hi rahega.
--
-- Purane Expert block backfill nahi hote: ye SQL lagne ke baad
-- jo naya block hoga wahi account block hoga. Pehle se blocked
-- user ko logout karna ho to Expert unblock karke dobara block
-- kare.
--
-- Varun ki haan ke bina live par mat lagao.

begin;

-- 1. Profile guard: Expert sirf Student/Peer ki row par block
--    wale column badal sake (trigger/RPC ke raaste). Type ya
--    personal details Expert kabhi nahi badal sakta, aur seedha
--    profiles UPDATE RLS se waise bhi band hai.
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

  if new.type is distinct from old.type
     and (auth.uid() is null or not public.is_admin()) then
    raise exception 'Only an admin can change a user role or block';
  end if;

  if (coalesce(v_new->>'is_admin_blocked', '')
        is distinct from coalesce(v_old->>'is_admin_blocked', '')
      or coalesce(v_new->>'admin_blocked_at', '')
        is distinct from coalesce(v_old->>'admin_blocked_at', '')
      or coalesce(v_new->>'admin_blocked_by', '')
        is distinct from coalesce(v_old->>'admin_blocked_by', ''))
     and (auth.uid() is null or not public.is_admin()) then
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

-- 2. user_blocks sync: Support Team ka block pehle jaisa, Expert
--    ka Student/Peer block bhi account block. Unblock par flag
--    tabhi hate jab koi aur qualifying blocker na bacha ho
--    (Support Team ka block Expert ke unblock se nahi hatega,
--    aur Expert ka block Support Team ke unblock se nahi).
create or replace function public.sync_admin_block_from_user_blocks()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_blocker_type text;
  v_target_type text;
  v_account_block boolean;
begin
  if tg_op = 'INSERT' then
    select type::text into v_blocker_type
      from public.profiles where id = new.blocker_id;
    select type::text into v_target_type
      from public.profiles where id = new.blocked_id;
    v_account_block :=
      (v_blocker_type = 'ADMIN' and coalesce(v_target_type, '') <> 'ADMIN')
      or (v_blocker_type = 'EXPERT'
          and coalesce(v_target_type, '') in ('STUDENT', 'PEER'));
    if v_account_block then
      update public.profiles
         set is_admin_blocked = true,
             admin_blocked_at = now(),
             admin_blocked_by = new.blocker_id
       where id = new.blocked_id;
      -- Session kill fail ho to bhi flag save rahe: app ki
      -- realtime/poll jaanch user ko bahar nikal degi.
      begin
        perform public.kill_user_sessions(new.blocked_id);
      exception when others then null;
      end;
    end if;
    return new;
  end if;
  -- DELETE
  select type::text into v_blocker_type
    from public.profiles where id = old.blocker_id;
  select type::text into v_target_type
    from public.profiles where id = old.blocked_id;
  v_account_block :=
    (v_blocker_type = 'ADMIN' and coalesce(v_target_type, '') <> 'ADMIN')
    or (v_blocker_type = 'EXPERT'
        and coalesce(v_target_type, '') in ('STUDENT', 'PEER'));
  if v_account_block and not exists (
       select 1 from public.user_blocks b
       join public.profiles a on a.id = b.blocker_id
        where b.blocked_id = old.blocked_id
          and (a.type::text = 'ADMIN'
               or (a.type::text = 'EXPERT'
                   and coalesce(v_target_type, '')
                       in ('STUDENT', 'PEER')))) then
    update public.profiles
       set is_admin_blocked = false,
           admin_blocked_at = null,
           admin_blocked_by = null
     where id = old.blocked_id;
  end if;
  return old;
exception when others then
  -- Sync fail ho to bhi asal block/unblock na ruke.
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_admin_block_from_user_blocks()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.user_blocks') is not null then
    execute 'drop trigger if exists sync_admin_block on public.user_blocks';
    execute 'create trigger sync_admin_block '
         || 'after insert or delete on public.user_blocks '
         || 'for each row execute function public.sync_admin_block_from_user_blocks()';
  end if;
end $$;

-- 3. Block RPC bhi wahi niyam: Support Team kisi ko bhi (Admin
--    chhod kar), Expert sirf Student/Peer ko.
create or replace function public.admin_set_user_block(
  target_user_id uuid, blocked boolean)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_caller_type text;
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
  select type::text into v_caller_type
    from public.profiles where id = auth.uid();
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
  if not public.is_admin()
     and not (coalesce(v_caller_type, '') = 'EXPERT'
              and coalesce(v_target_type, '') in ('STUDENT', 'PEER')) then
    raise exception 'This account cannot block this user';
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
                   'calmspaces.admin@sgtuniversity.org'
             or (a.type::text = 'EXPERT'
                 and coalesce(v_target_type, '')
                     in ('STUDENT', 'PEER')))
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
