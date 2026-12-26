-- =====================================================================
-- Calm Space — content_reports.updated_at (REVIEW BEFORE APPLYING)
-- =====================================================================
-- Wajah: report par Admin ki karwai (reviewed/actioned/dismissed)
-- par reporter ko closed-app push bhejna hai. send-push function
-- row ki umar verify karta hai, lekin content_reports mein sirf
-- created_at hai — Admin aksar report ke 15 minute baad karwai
-- karta hai, isliye created_at se umar jaanchna galat hoga.
-- Yeh migration updated_at jodta hai aur har update par database
-- khud use stamp karta hai (client par bharosa nahi).
-- Live DB par Varun ke yes ke bina apply nahi hoga. Iske live
-- hone se pehle report_update push 503 dega; report karwai ka
-- baaki kaam bilkul nahi rukega.
-- Idempotent; ek transaction mein.
-- =====================================================================

begin;

alter table public.content_reports
  add column if not exists updated_at timestamptz not null default now();

-- Purani rows: updated_at = created_at (karwai ka asal waqt
-- pata nahi, isliye sabse imaandaar purani value yahi hai).
update public.content_reports
set updated_at = created_at
where updated_at > created_at;

create or replace function public.touch_content_reports_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.touch_content_reports_updated_at()
  from public, anon, authenticated;

drop trigger if exists touch_content_reports_updated_at
  on public.content_reports;
create trigger touch_content_reports_updated_at
  before update on public.content_reports
  for each row execute function public.touch_content_reports_updated_at();

commit;
