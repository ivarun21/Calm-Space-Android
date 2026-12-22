-- Unique profile details (22 Dec 2026).
-- Varun ka niyam: username, email, phone number aur registration
-- number duplicate nahi hone chahiye, sirf unique.
-- App me check pehle se hai, ye SQL database me pakka niyam lagata
-- hai taaki ek hi pal me do save ho jayen to bhi duplicate na bane.
--
-- Purana data duplicate ho to woh index nahi lagega aur notice me
-- saaf dikhega ki kaunsi cheez duplicate hai. Pehle duplicate saaf
-- karo, phir ye file dobara chalao. Duplicate dekhne ke liye:
--   select lower(username), count(*) from public.profiles
--     where username is not null group by 1 having count(*) > 1;
--   select lower(email), count(*) from public.profiles
--     where email is not null group by 1 having count(*) > 1;
--   select phone_number, count(*) from public.profiles
--     where phone_number is not null group by 1 having count(*) > 1;
--   select registration_number, count(*) from public.profiles
--     where registration_number is not null group by 1 having count(*) > 1;
-- Varun ki haan ke bina live par mat lagao.

begin;

do $$
begin
  begin
    create unique index if not exists profiles_username_unique_idx
      on public.profiles (lower(username)) where username is not null;
  exception when unique_violation then
    raise notice 'Username duplicate hai, pehle saaf karo: %', sqlerrm;
  end;
  begin
    create unique index if not exists profiles_email_unique_idx
      on public.profiles (lower(email)) where email is not null;
  exception when unique_violation then
    raise notice 'Email duplicate hai, pehle saaf karo: %', sqlerrm;
  end;
  begin
    create unique index if not exists profiles_phone_unique_idx
      on public.profiles (phone_number) where phone_number is not null;
  exception when unique_violation then
    raise notice 'Phone number duplicate hai, pehle saaf karo: %', sqlerrm;
  end;
  begin
    create unique index if not exists profiles_registration_unique_idx
      on public.profiles (registration_number)
      where registration_number is not null;
  exception when unique_violation then
    raise notice 'Registration number duplicate hai, pehle saaf karo: %', sqlerrm;
  end;
end $$;

commit;
