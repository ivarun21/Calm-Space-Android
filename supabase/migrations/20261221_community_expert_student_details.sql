-- Community + Expert student details (21 Dec 2026).
-- Zaroori data ek dusre ka padh sakna chahiye: Community posts
-- har login user ko dikhein, Expert sabhi students ki details
-- padh sake. Private messages/journal/gratitude/mood/SOS/help
-- Expert ko nahi khulenge, woh band rahenge.

begin;

-- Expert/Admin pehchan. Admin account panel-check ke liye apna
-- type badal le to bhi wahi ek Admin account pehchana jaye.
create or replace function public.is_expert_or_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = auth.uid()
      and (
        p.type::text in ('EXPERT', 'ADMIN')
        or (
          lower(coalesce(p.email, '')) = 'calmspaces.admin@sgtuniversity.org'
          and lower(coalesce(u.email, '')) = 'calmspaces.admin@sgtuniversity.org'
        )
      )
  );
$$;
revoke all on function public.is_expert_or_admin() from public, anon;
grant execute on function public.is_expert_or_admin() to authenticated;

-- Public profile parat: sirf naam/username/type/registration/
-- course/photo/bio/public_key. Email/phone/DOB ismein nahi.
-- security_invoker band hai taaki profiles ki own-row rok is
-- surakshit parat ko na roke; view sirf upar wale column deti hai.
create or replace view public.public_profiles as
  select id, name, username, type, registration_number, course,
         profile_picture_index, bio, public_key
  from public.profiles;
alter view public.public_profiles set (security_invoker = false);
revoke all on public.public_profiles from public, anon;
grant select on public.public_profiles to authenticated;

-- Community feed: har login user ko saari posts. Student/Peer ko
-- likhne wale ka naam nahi milta (anonymous), Expert/Admin ko
-- naam milta hai. View profiles ki private jaankari nahi deti.
create or replace view public.community_feed as
  select
    cp.id as id,
    coalesce(cp.profile_id::text, cp.user_id::text) as author_id,
    case when public.is_expert_or_admin()
      then coalesce(p.name, p.username, 'User') else '' end as author_name,
    case when public.is_expert_or_admin()
      then coalesce(p.username, p.name, 'User') else '' end as author_username,
    coalesce(p.profile_picture_index, 0)::integer as author_profile_pic,
    coalesce(p.type::text, 'STUDENT') as author_type,
    cp.content as content,
    cp.media_url as media_url,
    cp.media_type::text as media_type,
    cp.created_at as created_at
  from public.community_post cp
  left join lateral (
    select pr.name, pr.username, pr.profile_picture_index, pr.type
    from public.profiles pr
    where pr.id = cp.profile_id
       or pr.registration_number::text = cp.user_id::text
    order by (pr.id = cp.profile_id) desc
    limit 1
  ) p on true;
alter view public.community_feed set (security_invoker = false);
revoke all on public.community_feed from public, anon;
grant select on public.community_feed to authenticated;

create or replace view public.community_comments as
  select
    pc.id as id,
    pc.post_id as post_id,
    coalesce(pc.profile_id::text, pc.user_id::text) as author_id,
    case when public.is_expert_or_admin()
      then coalesce(p.name, p.username, 'User') else '' end as author_name,
    case when public.is_expert_or_admin()
      then coalesce(p.username, p.name, 'User') else '' end as author_username,
    coalesce(p.profile_picture_index, 0)::integer as author_profile_pic,
    coalesce(p.type::text, 'STUDENT') as author_type,
    pc.content as content,
    pc.created_at as created_at
  from public.post_comment pc
  left join lateral (
    select pr.name, pr.username, pr.profile_picture_index, pr.type
    from public.profiles pr
    where pr.id = pc.profile_id
       or pr.registration_number::text = pc.user_id::text
    order by (pr.id = pc.profile_id) desc
    limit 1
  ) p on true;
alter view public.community_comments set (security_invoker = false);
revoke all on public.community_comments from public, anon;
grant select on public.community_comments to authenticated;

-- Expert/Admin: ek author ki poori student detail.
create or replace function public.get_author_details(author_id uuid)
returns table (
  id uuid,
  name text,
  username text,
  type text,
  registration_number text,
  email text,
  phone_number text,
  course text,
  bio text,
  profile_picture_index text
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select p.id, p.name, p.username, p.type::text,
         p.registration_number::text, p.email, p.phone_number::text,
         p.course::text, p.bio, p.profile_picture_index::text
    from public.profiles p
   where p.id = author_id
     and public.is_expert_or_admin();
$$;
revoke all on function public.get_author_details(uuid) from public, anon;
grant execute on function public.get_author_details(uuid) to authenticated;

-- Expert/Admin: sabhi Student/Peer ki details ek saath.
-- DOB, PIN hash, band key jaisi gupt jaankari ismein nahi hai.
create or replace function public.get_student_details_for_expert()
returns table (
  id uuid,
  name text,
  username text,
  type text,
  registration_number text,
  email text,
  phone_number text,
  course text,
  bio text,
  profile_picture_index text
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select p.id, p.name, p.username, p.type::text,
         p.registration_number::text, p.email, p.phone_number::text,
         p.course::text, p.bio, p.profile_picture_index::text
    from public.profiles p
   where p.type::text in ('STUDENT', 'PEER')
     and public.is_expert_or_admin()
   order by p.name nulls last, p.registration_number;
$$;
revoke all on function public.get_student_details_for_expert() from public, anon;
grant execute on function public.get_student_details_for_expert() to authenticated;

-- Private data Expert ko band: restrictive SELECT policy har
-- purani permissive policy ke upar bhi laagu hoti hai.
-- Messages sirf dono baat karne walon ko, journal/gratitude/mood
-- sirf khud ko, help bhejne wale ya Admin ko, SOS khud ya Admin ko.
do $$
declare
  item record;
begin
  for item in
    select * from (values
      ('messages', 'sender_id::text = auth.uid()::text or receiver_id::text = auth.uid()::text'),
      ('journal_entries', 'user_id::text = auth.uid()::text'),
      ('gratitude_entries', 'user_id::text = auth.uid()::text'),
      ('mood_entries', 'user_id::text = auth.uid()::text'),
      ('help', 'sender_id::text = auth.uid()::text or public.is_admin()'),
      ('student_locations', 'student_reg::text = public.my_registration_number()::text or public.is_admin()')
    ) as t(table_name, rule)
  loop
    if to_regclass('public.' || item.table_name) is not null then
      execute format('alter table public.%I enable row level security', item.table_name);
      execute format('revoke all on table public.%I from anon', item.table_name);
      execute format('drop policy if exists %I on public.%I',
                     item.table_name || '_private_select_guard', item.table_name);
      execute format(
        'create policy %I on public.%I as restrictive for select to authenticated using (%s)',
        item.table_name || '_private_select_guard', item.table_name, item.rule);
    end if;
  end loop;
end $$;

commit;
