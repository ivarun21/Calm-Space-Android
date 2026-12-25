-- PIN ek hi baar (26 Dec 2026, Varun).
-- Forget ke baad PIN ek baar verify hote hi asal key naye
-- password wali key se band karke database mein save hoti
-- hai. Band copy sirf naye password se khulti hai, database
-- kholne wala use khol nahi sakta. Phir kisi bhi phone par
-- wahi password se login karte hi data khul jata hai, PIN
-- har baar nahi maangta. PIN sirf agle Forget par aayega.
-- Band copy sirf apne account ko milti hai (auth.uid()),
-- anon ko kuch nahi, column seedha select bhi band hai.
--
-- Ye file khud poori hai: public.user_keys table na ho to
-- yahi file use bana deti hai (26 Dec 2026 ko live chalane
-- par table na hone se SQL fail ho gaya tha). Koi pehle
-- wali E2E setup file chalana zaroori nahi hai. File dobara
-- chalana bhi safe hai, kuch delete nahi hota.

begin;

-- Band copy ki apni table. Ek account ki ek hi band copy.
create table if not exists public.user_keys (
  user_id uuid primary key
    references auth.users (id) on delete cascade,
  password_key_wrap text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Table pehle se kisi purane roop mein ho to kami poori karo.
alter table public.user_keys
  add column if not exists password_key_wrap text;
alter table public.user_keys
  add column if not exists created_at timestamptz not null default now();
alter table public.user_keys
  add column if not exists updated_at timestamptz not null default now();

-- Seedha table kisi ko nahi milega, sirf neeche wale do
-- function (apna account, auth.uid()) band copy denge.
alter table public.user_keys enable row level security;
revoke all on table public.user_keys from public, anon, authenticated;

comment on table public.user_keys is
  'Password se band private key copy. Sirf set/get_password_key_wrap function se, apne account ko.';

-- Purani jagah (profiles) par bhi column rakho taaki purana
-- data aur purana code dono chalte rahein. Profiles table
-- na ho to ye hissa chup chaap chhod do, user_keys hi
-- asal jagah hai.
do $$
begin
  if to_regclass('public.profiles') is not null then
    execute 'alter table public.profiles '
      || 'add column if not exists password_key_wrap text';
  end if;
end $$;

-- Profiles mein pehle se band copy padi ho to user_keys
-- mein le aao, taaki PIN dobara na maange.
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'profiles'
       and column_name = 'password_key_wrap'
  ) then
    execute $sql$
      insert into public.user_keys (user_id, password_key_wrap)
      select p.id, p.password_key_wrap
        from public.profiles p
        join auth.users u on u.id = p.id
       where p.password_key_wrap is not null
          on conflict (user_id) do update
             set password_key_wrap = excluded.password_key_wrap,
                 updated_at = now()
           where public.user_keys.password_key_wrap is null
    $sql$;
  end if;
end $$;

create or replace function public.set_password_key_wrap(p_wrap text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or p_wrap is null or length(p_wrap) < 20 then
    return false;
  end if;
  -- Asal save user_keys mein hai: profiles row ho ya na ho,
  -- band copy save ho jayegi aur PIN har baar nahi aayega.
  insert into public.user_keys (user_id, password_key_wrap, updated_at)
  values (auth.uid(), p_wrap, now())
  on conflict (user_id) do update
     set password_key_wrap = excluded.password_key_wrap,
         updated_at = now();
  -- Profiles wali purani jagah bhi saath rakho. Ye fail ho
  -- to bhi save pakka hai, isliye error yahin rok lo.
  begin
    update public.profiles
       set password_key_wrap = p_wrap
     where id = auth.uid();
  exception when others then
    null;
  end;
  return true;
exception when others then
  return false;
end;
$$;
revoke all on function public.set_password_key_wrap(text) from public, anon;
grant execute on function public.set_password_key_wrap(text) to authenticated;

create or replace function public.get_password_key_wrap()
returns text
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  wrap text;
begin
  if auth.uid() is null then
    return null;
  end if;
  select password_key_wrap into wrap
    from public.user_keys
   where user_id = auth.uid();
  if wrap is not null then
    return wrap;
  end if;
  -- Purani jagah par padi band copy bhi mil jaye.
  begin
    select password_key_wrap into wrap
      from public.profiles
     where id = auth.uid();
  exception when others then
    wrap := null;
  end;
  return wrap;
end;
$$;
revoke all on function public.get_password_key_wrap() from public, anon;
grant execute on function public.get_password_key_wrap() to authenticated;

-- Band copy wala column seedha select se band rakho, baaki
-- surakshit column login wale user ko milte rahein.
do $$
declare cols text;
begin
  if to_regclass('public.profiles') is null then
    return;
  end if;
  select string_agg(quote_ident(column_name), ', ')
    into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name not in (
       'recovery_pin_hash', 'recovery_key_wrap',
       'account_recovery_wrap', 'password_key_wrap'
     );
  if cols is null then
    return;
  end if;
  revoke select on table public.profiles from authenticated, anon;
  execute format('grant select (%s) on table public.profiles to authenticated', cols);
end $$;

do $$
begin
  if to_regclass('public.profiles') is not null then
    execute 'revoke all on table public.profiles from anon';
  end if;
end $$;

commit;

-- Chalane ke baad jaanch (SQL Editor mein alag se chalao):
--   select to_regclass('public.user_keys');
--   select proname from pg_proc
--    where proname in ('set_password_key_wrap',
--                      'get_password_key_wrap');
