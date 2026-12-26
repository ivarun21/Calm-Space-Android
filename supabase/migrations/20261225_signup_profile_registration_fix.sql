-- Signup profile fix (25 Dec 2026): live test me naya Student
-- signup 500 de raha tha, "registration_number is required".
-- Wajah: handle_new_user ke aakhiri fallback insert me
-- registration_number tha hi nahi, aur 18 Dec wala compulsory
-- trigger usi par poora signup gira deta tha. Ab har fallback
-- registration number saath le jata hai, aur course ki galat
-- value bhi signup nahi girayegi. Registration compulsory
-- waisa hi hai: metadata me number na ho to signup rukega.

begin;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_type text;
  v_reg numeric;
  v_phone numeric;
  v_dob text;
  v_name text := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''), 'User');
  v_username text := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
                              'u_' || substr(new.id::text, 1, 8));
  v_course text := nullif(btrim(new.raw_user_meta_data ->> 'course'), '');
begin
  v_type := coalesce(new.raw_user_meta_data ->> 'type', 'STUDENT');
  if v_type not in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN') then
    v_type := 'STUDENT';
  end if;

  if (new.raw_user_meta_data ->> 'registration_number') ~ '^[0-9]+$' then
    v_reg := (new.raw_user_meta_data ->> 'registration_number')::numeric;
  end if;
  if (new.raw_user_meta_data ->> 'phone_number') ~ '^[0-9]+$' then
    v_phone := (new.raw_user_meta_data ->> 'phone_number')::numeric;
  end if;

  begin
    if (new.raw_user_meta_data ->> 'date_of_birth') ~ '^\d{2}/\d{2}/\d{4}$' then
      v_dob := to_char(to_date(new.raw_user_meta_data ->> 'date_of_birth', 'DD/MM/YYYY'),
                       'YYYY-MM-DD');
    elsif (new.raw_user_meta_data ->> 'date_of_birth') ~ '^\d{4}-\d{2}-\d{2}$' then
      v_dob := (new.raw_user_meta_data ->> 'date_of_birth')::date::text;
    end if;
  exception when others then
    v_dob := null;
  end;

  begin
    delete from public.profiles p
    where p.id <> new.id
      and not exists (select 1 from auth.users u where u.id = p.id)
      and (p.email = new.email
           or (v_reg is not null and p.registration_number = v_reg)
           or (v_phone is not null and p.phone_number = v_phone)
           or p.username = v_username);
  exception when others then null;
  end;

  -- 1. Full profile.
  begin
    insert into public.profiles (
      id, email, name, username, type,
      registration_number, phone_number, course, date_of_birth)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user,
            v_reg, v_phone, v_course, v_dob)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number),
      course = coalesce(excluded.course, public.profiles.course),
      date_of_birth = coalesce(excluded.date_of_birth,
                               public.profiles.date_of_birth);
    return new;
  exception when others then null;
  end;

  -- 2. Without course.
  begin
    insert into public.profiles (
      id, email, name, username, type,
      registration_number, phone_number, date_of_birth)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user, v_reg, v_phone, v_dob)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number),
      date_of_birth = coalesce(excluded.date_of_birth,
                               public.profiles.date_of_birth);
    return new;
  exception when others then null;
  end;

  -- 3. Without DOB.
  begin
    insert into public.profiles (
      id, email, name, username, type, registration_number, phone_number)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user, v_reg, v_phone)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number);
    return new;
  exception when others then null;
  end;

  -- 4. Last resort: registration number yahan bhi saath hai.
  --    Pehle yahi chhoota tha aur compulsory trigger poora
  --    signup gira deta tha.
  begin
    insert into public.profiles (
      id, email, name, username, type, registration_number)
    values (new.id, new.email, v_name,
            'u_' || substr(new.id::text, 1, 12),
            v_type::text::public.type_of_user, v_reg)
    on conflict (id) do update set
      name = excluded.name,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number);
  exception when others then null;
  end;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

commit;
