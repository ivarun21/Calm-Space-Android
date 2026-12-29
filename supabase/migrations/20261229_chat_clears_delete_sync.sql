-- Chat delete/clear sab device par: account ka cutoff tombstone.
-- Messages shared hain, dusre bande ki copy nahi mit-ti.
create table if not exists public.chat_clears (
  owner_id uuid not null,
  partner_id uuid not null,
  cutoff_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, partner_id)
);
alter table public.chat_clears enable row level security;
drop policy if exists "chat_clears_own" on public.chat_clears;
create policy "chat_clears_own" on public.chat_clears
  for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.chat_clears to authenticated;
alter table public.chat_clears replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.chat_clears;
exception when duplicate_object then null; end $$;
