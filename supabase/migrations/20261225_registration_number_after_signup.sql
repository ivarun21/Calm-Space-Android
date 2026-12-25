-- Registration number register page se hataya (Varun, 25 Dec 2026).
-- Naya account bina registration number ke banta hai; login ke
-- baad Update Your Profile page par registration number, phone
-- number aur date of birth bharna compulsory hai, bina bhare
-- home nahi khulta. Isliye INSERT par null chalega, lekin
-- number diya gaya ho to sahi (positive) hona chahiye, aur ek
-- baar set hone ke baad hataya nahi ja sakta.

begin;

create or replace function public.require_registration_number()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.registration_number is not null
       and new.registration_number <= 0 then
      raise exception 'registration_number is required'
        using errcode = '23502';
    end if;
  elsif tg_op = 'UPDATE' then
    if old.registration_number is not null
       and (new.registration_number is null
            or new.registration_number <= 0) then
      raise exception 'registration_number cannot be removed'
        using errcode = '23502';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.require_registration_number()
  from public, anon, authenticated;

drop trigger if exists profiles_require_registration_number
  on public.profiles;
create trigger profiles_require_registration_number
  before insert or update of registration_number on public.profiles
  for each row execute function public.require_registration_number();

commit;
