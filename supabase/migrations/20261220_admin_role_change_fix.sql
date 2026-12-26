-- Admin role change fix (20 Dec 2026, Varun: Admin panel se kisi
-- ka role change nahi ho raha).
-- Wajah: is_admin() sirf type='ADMIN' dekhta tha. Admin account
-- panel check ke liye apna role Peer/Expert/Student kar le to
-- woh Admin panel mein hote hue bhi dusro ka role nahi badal
-- sakta tha, aur guard trigger bhi wahi rok lagata tha.
-- Fix: Calm Space Admin account ki pehchan email se bhi pakki
-- hai (auth email + profile email dono wahi hon). Dusra koi
-- account isse Admin nahi banta; ek-Admin lock waise hi hai.

begin;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.type::text = 'ADMIN'
        or (lower(coalesce(p.email, ''))
              = 'calmspaces.admin@sgtuniversity.org'
            and exists (
              select 1 from auth.users u
              where u.id = auth.uid()
                and lower(coalesce(u.email, ''))
                    = 'calmspaces.admin@sgtuniversity.org')))
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Role guard: Admin dusro ka role badle, Admin account khud ka
-- bhi (panel check), baaki koi apna role nahi badal sakta.
create or replace function public.guard_profile_type()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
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
    if auth.uid() is null then
      return new;
    end if;
    if public.is_admin() then
      return new;
    end if;
    raise exception 'Only an admin can change user roles';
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

-- Role change RPC dobara pakka, wahi niyam.
create or replace function public.admin_set_user_role(
  target_user_id uuid,
  new_type text
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  target_type text;
  saved_type text;
begin
  if caller_id is null or target_user_id is null then
    raise exception 'Not allowed';
  end if;
  if new_type not in ('STUDENT', 'PEER', 'EXPERT') then
    raise exception 'Role not allowed';
  end if;
  if target_user_id = caller_id then
    raise exception 'Admin cannot change their own role here';
  end if;
  if not public.is_admin() then
    raise exception 'Only admin can change user roles';
  end if;
  select type::text into target_type
    from public.profiles where id = target_user_id;
  if target_type is null then
    raise exception 'User not found';
  end if;
  if lower(coalesce((select email from public.profiles
                      where id = target_user_id), ''))
       = 'calmspaces.admin@sgtuniversity.org' then
    raise exception 'The admin account role cannot be changed here';
  end if;
  execute format(
    'update public.profiles set type = %L where id = %L returning type::text',
    new_type, target_user_id)
    into saved_type;
  return jsonb_build_object('id', target_user_id, 'type', saved_type);
end;
$$;
revoke all on function public.admin_set_user_role(uuid, text)
  from public, anon;
grant execute on function public.admin_set_user_role(uuid, text)
  to authenticated;

commit;
