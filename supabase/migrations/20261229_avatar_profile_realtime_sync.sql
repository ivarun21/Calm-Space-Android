-- Avatar choice profiles.profile_picture_index mein save hoti hai.
-- Dusre device par turant sync ke liye profiles realtime mein rakho.
-- Koi row update/delete nahi hota.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;
