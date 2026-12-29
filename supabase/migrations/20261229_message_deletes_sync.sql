-- Ek-ek message delete sab device par: account ka tombstone.
-- Dusre bande ki copy nahi mit-ti; messages row chhua nahi jata.
create table if not exists public.message_deletes (
  owner_id uuid not null,
  message_id text not null,
  partner_id uuid,
  deleted_at timestamptz not null default now(),
  primary key (owner_id, message_id)
);
alter table public.message_deletes enable row level security;
drop policy if exists "message_deletes_own" on public.message_deletes;
create policy "message_deletes_own" on public.message_deletes
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());
grant select, insert, update, delete on public.message_deletes to authenticated;
alter table public.message_deletes replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'message_deletes'
  ) then
    alter publication supabase_realtime add table public.message_deletes;
  end if;
end $$;
