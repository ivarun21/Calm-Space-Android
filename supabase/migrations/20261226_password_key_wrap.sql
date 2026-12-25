-- PIN ek hi baar (26 Dec 2026, Varun).
-- Forget ke baad PIN ek baar verify hote hi asal key naye
-- password wali key se band karke database mein save hoti
-- hai. Band copy sirf naye password se khulti hai, database
-- kholne wala use khol nahi sakta. Phir kisi bhi phone par
-- wahi password se login karte hi data khul jata hai, PIN
-- har baar nahi maangta. PIN sirf agle Forget par aayega.
-- Band copy sirf apne account ko milti hai (auth.uid()),
-- anon ko kuch nahi, column seedha select bhi band hai.

begin;

alter table public.profiles
  add column if not exists password_key_wrap text;

create or replace function public.set_password_key_wrap(p_wrap text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or p_wrap is null or length(p_wrap) < 20 then
    return false;
  end if;
  update public.profiles
     set password_key_wrap = p_wrap
   where id = auth.uid();
  return found;
exception when others then
  return false;
end;
$$;
revoke all on function public.set_password_key_wrap(text) from public, anon;
grant execute on function public.set_password_key_wrap(text) to authenticated;

create or replace function public.get_password_key_wrap()
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select password_key_wrap from public.profiles
   where id = auth.uid();
$$;
revoke all on function public.get_password_key_wrap() from public, anon;
grant execute on function public.get_password_key_wrap() to authenticated;

-- Band copy wala column seedha select se band rakho, baaki
-- surakshit column login wale user ko milte rahein.
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ')
    into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name not in (
       'recovery_pin_hash', 'recovery_key_wrap',
       'account_recovery_wrap', 'password_key_wrap'
     );
  revoke select on table public.profiles from authenticated, anon;
  execute format('grant select (%s) on table public.profiles to authenticated', cols);
end $$;
revoke all on table public.profiles from anon;

commit;
