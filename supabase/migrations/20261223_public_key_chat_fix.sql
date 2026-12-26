-- Chat "Private" fix (23 Dec 2026).
-- Chat asal text tabhi khulti hai jab dusre user ki public key
-- app ko mile. Uske liye profiles.public_key column aur
-- public_profiles view mein public_key dono pakke hone chahiye.
-- Inme se ek bhi live par na ho to har encrypted message
-- "Private" dikhta hai, sahi PIN/password ke baad bhi.
-- Ye file sirf wahi do cheezein pakki karti hai, koi data
-- delete ya badal nahi karti. Varun ki haan ke bina live par
-- mat chalao.

begin;

alter table public.profiles
  add column if not exists public_key text;

comment on column public.profiles.public_key is
  'NaCl box public key (base64), password-derived. Private key database mein nahi aati.';

-- Login wala user apni aur dusro ki public key padh sake:
-- apni row profiles se, dusro ki public_profiles view se.
grant select (public_key) on public.profiles to authenticated;

create or replace view public.public_profiles as
  select id, name, username, type, registration_number, course,
         profile_picture_index, bio, public_key
  from public.profiles;
alter view public.public_profiles set (security_invoker = false);
revoke all on public.public_profiles from public, anon;
grant select on public.public_profiles to authenticated;

commit;
