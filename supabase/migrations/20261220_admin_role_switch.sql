-- Admin account role switch (20 Dec 2026, Varun ka design).
-- User apna role khud kabhi nahi badal sakta. Role sirf Admin
-- dusro ka badlega. Khaas feature: sirf Calm Space Admin wala
-- ek account khud ko Peer/Expert/Student bana sakta hai panel
-- check karne ke liye, aur wapas Admin bhi ban sakta hai, logout
-- login ke baad bhi. Dusra koi Admin kabhi nahi ban sakta.
-- Seema: Supabase dashboard ka poora access jiske paas hai woh
-- trigger hata sakta hai, isliye login sirf Varun ke paas rahe.

begin;

create or replace function public.only_one_admin()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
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

  -- Admin account ki pehchan band hai, role badal sakta hai.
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

-- Khud ka role sirf Admin account badlega, baaki koi nahi.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_key text;
  v_admin_account boolean :=
    lower(coalesce(old.email, ''))
      = 'calmspaces.admin@sgtuniversity.org';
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

create or replace function public.guard_profile_type_change()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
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

-- Sirf Admin account khud ka role badle, wapas Admin samet.
create or replace function public.set_admin_account_role(new_type text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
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
  if coalesce(v_auth_email, '') <> 'calmspaces.admin@sgtuniversity.org'
     or coalesce(v_profile_email, '')
        <> 'calmspaces.admin@sgtuniversity.org' then
    raise exception 'Only the Calm Space admin account can switch its own role';
  end if;
  execute format(
    'update public.profiles set type = %L where id = %L returning type::text',
    new_type, auth.uid())
    into v_saved;
  return jsonb_build_object('id', auth.uid(), 'type', v_saved);
end;
$$;
revoke all on function public.set_admin_account_role(text)
  from public, anon;
grant execute on function public.set_admin_account_role(text)
  to authenticated;

commit;
