-- Calendar slots: 9:00 AM se shuru, Sunday ko koi slot nahi
-- (Varun, 21 Dec 2026). Pichhli date par booking pehle se band hai.
-- 1. generate_provider_slots ab 8 AM wala slot nahi banata aur
--    Sunday chhod deta hai (role badalne par bhi yahi chalega).
-- 2. Aane wale bina-booking Sunday / 9 AM se pehle wale purane slot
--    delete ho jate hain. Booked slot kabhi delete nahi hota.
-- App side par ye slot pehle se chhupe hain; ye file live karne se
-- database bhi saaf ho jayega. Idempotent hai.

begin;

create or replace function public.generate_provider_slots(
  p_id uuid, p_name text, p_reg text, p_type text
) returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_now time := (now() at time zone 'Asia/Kolkata')::time;
  v_made integer := 0;
begin
  if p_type = 'EXPERT' then
    insert into public.expert_schedule
      (expert_id, expert_name, expert_registration_number, date,
       start_time, end_time, is_available, is_booked)
    select p_id, p_name, p_reg, d.day::date,
           t.start_time, t.end_time, true, false
    from generate_series(v_today, v_today + 29, interval '1 day') as d(day)
    cross join (values
      ('09:00'::time, '09:50'::time),
      ('10:00'::time, '10:50'::time),
      ('11:00'::time, '11:50'::time),
      ('12:00'::time, '12:50'::time), ('14:00'::time, '14:50'::time),
      ('15:00'::time, '15:50'::time)
    ) as t(start_time, end_time)
    where extract(dow from d.day) <> 0
      and not (d.day::date = v_today and t.start_time <= v_now)
      and not exists (
        select 1 from public.expert_schedule s
        where s.expert_id = p_id and s.date = d.day::date
          and s.start_time = t.start_time)
      and not exists (
        select 1 from public.auto_slot_cleared_dates c
        where c.owner_id = p_id and c.date = d.day::date);
    get diagnostics v_made = row_count;
  elsif p_type = 'PEER' then
    insert into public.student_schedule
      (peer_id, peer_name, peer_registration_number, date,
       start_time, end_time, is_available, is_booked)
    select p_id, p_name, p_reg, d.day::date,
           t.start_time, t.end_time, true, false
    from generate_series(v_today, v_today + 29, interval '1 day') as d(day)
    cross join (values
      ('09:00'::time, '09:50'::time),
      ('10:00'::time, '10:50'::time),
      ('11:00'::time, '11:50'::time),
      ('12:00'::time, '12:50'::time), ('14:00'::time, '14:50'::time),
      ('15:00'::time, '15:50'::time)
    ) as t(start_time, end_time)
    where extract(dow from d.day) <> 0
      and not (d.day::date = v_today and t.start_time <= v_now)
      and not exists (
        select 1 from public.student_schedule s
        where s.peer_id = p_id and s.date = d.day::date
          and s.start_time = t.start_time)
      and not exists (
        select 1 from public.auto_slot_cleared_dates c
        where c.owner_id = p_id and c.date = d.day::date);
    get diagnostics v_made = row_count;
  end if;
  return v_made;
exception when undefined_table or undefined_column then
  return 0;
end;
$$;
revoke all on function public.generate_provider_slots(uuid, text, text, text)
  from public, anon, authenticated;

-- Purane bina-booking Sunday / 9 AM se pehle wale aane wale slot saaf.
-- Booked slot (is_booked ya booked_by) kabhi nahi hat-ta.
delete from public.expert_schedule
 where date >= (now() at time zone 'Asia/Kolkata')::date
   and (extract(dow from date) = 0 or start_time < '09:00'::time)
   and coalesce(is_booked, false) = false
   and booked_by is null;

delete from public.student_schedule
 where date >= (now() at time zone 'Asia/Kolkata')::date
   and (extract(dow from date) = 0 or start_time < '09:00'::time)
   and coalesce(is_booked, false) = false
   and booked_by is null;

commit;
