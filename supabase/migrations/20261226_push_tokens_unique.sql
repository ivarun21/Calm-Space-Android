-- Token save pakka karo: ek account + ek phone token ki ek hi row.
-- Duplicate purani rows pehle hatao, phir unique bandish lagao taaki
-- app ka upsert (onConflict user_id,push_token) hamesha chale.
delete from public.push_tokens a
using public.push_tokens b
where a.user_id = b.user_id
  and a.push_token = b.push_token
  and a.ctid < b.ctid;

create unique index if not exists push_tokens_user_token_unique
  on public.push_tokens (user_id, push_token);

alter table public.push_tokens enable row level security;
drop policy if exists "push_tokens_manage_own" on public.push_tokens;
create policy "push_tokens_manage_own" on public.push_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
grant select, insert, update, delete on table public.push_tokens to authenticated;
