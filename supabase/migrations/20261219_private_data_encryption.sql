-- Private data encryption + role lock (19 Dec 2026, Varun)
-- NOT applied live. Varun ki alag haan ke baad hi chalana hai.
--
-- 1. profiles.public_key: har user ki public key. Keypair account
--    password + email se banta hai, isliye dusre phone par wahi
--    login se wahi key ban jati hai aur data sync hokar khul jata
--    hai. Private key database mein kabhi nahi aati.
-- 2. Messages / journal / gratitude / booking reason ka text app
--    encrypt karke bhejta hai (csenc1. prefix wala ciphertext usi
--    purane text column mein jata hai), isliye un tables mein
--    column badlav nahi chahiye. Database kholne wala ciphertext
--    hi dekhega, asal text nahi.
-- 3. Role lock dobara pakka: naya account hamesha STUDENT, apna
--    role koi nahi badal sakta, student/peer/expert aapas mein
--    role nahi badal sakte, sirf admin dusre ka role badal sakta
--    hai. SQL editor / service role (auth.uid() null) chalega.
-- Mood, help messages aur SOS location visible rahenge, unhe
-- is migration mein chhua nahi gaya hai.

begin;

alter table public.profiles
  add column if not exists public_key text;

comment on column public.profiles.public_key is
  'NaCl box public key (base64), password-derived. Private key database mein nahi aati.';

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
    if public.is_admin() and auth.uid() <> old.id then
      return new;
    end if;
    raise exception 'Only an admin can change user roles';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_type() from public, anon, authenticated;

drop trigger if exists guard_profile_type on public.profiles;
create trigger guard_profile_type
  before insert or update of type on public.profiles
  for each row execute function public.guard_profile_type();

commit;
