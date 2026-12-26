-- Registration number compulsory for every NEW profile (18 Dec 2026).
-- Existing profiles with a null registration_number (known: a few old
-- accounts) are NOT touched and can still update other fields; they
-- just cannot be created that way again. Once a registration number
-- is set it cannot be cleared back to null.
-- Help form is unaffected: help_messages registration stays optional.
-- WARNING (shared DB): any signup path that does not send a
-- registration number (e.g. an old web signup form) will fail to
-- create its profile row until it sends one.

begin;

create or replace function public.require_registration_number()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.registration_number is null or new.registration_number <= 0 then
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
