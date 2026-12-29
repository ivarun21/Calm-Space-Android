-- Expert SOS location access — Calm Space.
-- Varun, 29 Dec 2026: Expert Support mein Admin jaisa Location
-- feature chahiye — shared SOS location dekhna, Mark Inactive aur
-- Delete. Student/Peer ko dusron ki location kabhi nahi milegi.
-- Apni location share karne wala insert niyam waisa hi rehta hai.
-- Koi row delete/update nahi hota, sirf policies badalti hain.

begin;

create or replace function public.is_expert_or_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and type::text in ('EXPERT', 'ADMIN')
  );
$$;

revoke all on function public.is_expert_or_admin() from public, anon;
grant execute on function public.is_expert_or_admin() to authenticated;

alter table public.student_locations enable row level security;
revoke all on table public.student_locations from anon;
grant select, insert, update, delete on table public.student_locations to authenticated;

-- Expert/Admin har SOS row padh sakte hain; baaki user sirf apni
-- (client save confirm karne ke liye inserted id wapas padhta hai).
drop policy if exists "student_locations_select_admin" on public.student_locations;
drop policy if exists "student_locations_select_expert_admin" on public.student_locations;
create policy "student_locations_select_expert_admin" on public.student_locations
  for select to authenticated
  using (
    public.is_expert_or_admin()
    or student_reg::text = public.my_registration_number()::text
  );

-- Expert/Admin Mark Inactive kar sakte hain. Apni active row ko
-- inactive karne wali purani policy alag se waisi hi rehti hai.
drop policy if exists "student_locations_update_admin" on public.student_locations;
drop policy if exists "student_locations_update_expert_admin" on public.student_locations;
create policy "student_locations_update_expert_admin" on public.student_locations
  for update to authenticated
  using (public.is_expert_or_admin())
  with check (public.is_expert_or_admin());

-- Expert/Admin shared location delete kar sakte hain; user apni bhi.
drop policy if exists "student_locations_delete_own_or_admin" on public.student_locations;
drop policy if exists "student_locations_delete_own_or_expert_admin" on public.student_locations;
create policy "student_locations_delete_own_or_expert_admin" on public.student_locations
  for delete to authenticated
  using (
    public.is_expert_or_admin()
    or student_reg::text = public.my_registration_number()::text
  );

commit;

-- Expert/Admin location screen realtime SOS rows sunti hai.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'student_locations'
  ) then
    alter publication supabase_realtime add table public.student_locations;
  end if;
end $$;
