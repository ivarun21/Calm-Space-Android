-- Purane user naye user jaisi style/data par (Varun, 29 Dec 2026).
-- Kuch delete nahi hota. Sirf pehchani hui value naye format mein
-- badalti hai; khaali/galat details gate maangega. Course enum ki
-- purani spelling app peeche normalize karti hai, yahan enum ko
-- haath nahi lagaya gaya.
begin;

-- DOB: DD/MM/YYYY, DD-MM-YYYY, YYYY/MM/DD -> YYYY-MM-DD.
update public.profiles
set date_of_birth = to_char(
  case
    when date_of_birth ~ '^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$'
      then to_date(regexp_replace(date_of_birth, '[/.]', '-', 'g'), 'DD-MM-YYYY')
    when date_of_birth ~ '^\d{4}[/.]\d{1,2}[/.]\d{1,2}'
      then to_date(left(regexp_replace(date_of_birth, '[/.]', '-', 'g'), 10), 'YYYY-MM-DD')
    else null
  end,
  'YYYY-MM-DD'
)
where date_of_birth ~ '^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$'
   or date_of_birth ~ '^\d{4}[/.]\d{1,2}[/.]\d{1,2}';

-- Phone: +91 wala 12-digit numeric -> asal 10-digit.
update public.profiles
set phone_number = phone_number - 910000000000
where phone_number between 916000000000 and 919999999999;

-- Naam/bio ke aage-peeche ki khaali jagah saaf, value wahi.
update public.profiles
set name = regexp_replace(btrim(name), '\s+', ' ', 'g')
where name is not null and name <> regexp_replace(btrim(name), '\s+', ' ', 'g');

update public.profiles
set bio = left(btrim(bio), 300)
where bio is not null and bio <> left(btrim(bio), 300);

-- Username/email chhote akshar mein, sirf jab dusre account se
-- takraav na ho. Takraav wala account waisa hi rahega.
update public.profiles p
set username = lower(regexp_replace(btrim(p.username), '\s', '', 'g'))
where p.username is not null
  and p.username <> lower(regexp_replace(btrim(p.username), '\s', '', 'g'))
  and lower(regexp_replace(btrim(p.username), '\s', '', 'g')) ~ '^[a-z0-9][a-z0-9._]{2,49}$'
  and not exists (
    select 1 from public.profiles other
    where other.id <> p.id
      and lower(regexp_replace(btrim(coalesce(other.username, '')), '\s', '', 'g'))
        = lower(regexp_replace(btrim(p.username), '\s', '', 'g'))
  );

update public.profiles p
set email = lower(btrim(p.email))
where p.email is not null
  and p.email <> lower(btrim(p.email))
  and not exists (
    select 1 from public.profiles other
    where other.id <> p.id
      and lower(btrim(coalesce(other.email, ''))) = lower(btrim(p.email))
  );

-- Profile photo default: khaali/galat index par naye user wala 0.
update public.profiles
set profile_picture_index = 0
where profile_picture_index is null or profile_picture_index < 0;

-- Purane slot delete nahi: aane wale bina-booking Sunday ya
-- 9 AM-4 PM ke bahar wale slot sirf unavailable ho jayenge.
-- Booked slot bilkul nahi chhuega.
update public.expert_schedule
set is_available = false
where date >= (now() at time zone 'Asia/Kolkata')::date
  and (extract(dow from date) = 0
    or start_time < '09:00'::time
    or start_time >= '16:00'::time
    or coalesce(end_time, start_time + interval '50 minutes') > '16:00'::time)
  and coalesce(is_booked, false) = false
  and booked_by is null;

update public.student_schedule
set is_available = false
where date >= (now() at time zone 'Asia/Kolkata')::date
  and (extract(dow from date) = 0
    or start_time < '09:00'::time
    or start_time >= '16:00'::time
    or coalesce(end_time, start_time + interval '50 minutes') > '16:00'::time)
  and coalesce(is_booked, false) = false
  and booked_by is null;

commit;
