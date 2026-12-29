-- Profile gate stuck fix (Varun, 29 Dec 2026): registration
-- number badalne par linked record (community post aadi) save
-- rok deta tha. profiles(registration_number) ko reference
-- karne wale har foreign key par ON UPDATE CASCADE lagao, taaki
-- sahi number save hote hi linked record khud saath badal jaye.
-- Live database par ye alag se Varun ki haan se chalega.

begin;

do $$
declare
  fk record;
begin
  for fk in
    select
      con.conname as constraint_name,
      nsp.nspname as schema_name,
      rel.relname as table_name,
      pg_get_constraintdef(con.oid) as definition
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_class ref on ref.oid = con.confrelid
    join pg_namespace refnsp on refnsp.oid = ref.relnamespace
    where con.contype = 'f'
      and refnsp.nspname = 'public'
      and ref.relname = 'profiles'
      and exists (
        select 1
        from unnest(con.confkey) as key(attnum)
        join pg_attribute att
          on att.attrelid = ref.oid and att.attnum = key.attnum
        where att.attname = 'registration_number'
      )
      and con.confupdtype <> 'c'
  loop
    execute format(
      'alter table %I.%I drop constraint %I',
      fk.schema_name, fk.table_name, fk.constraint_name
    );
    execute format(
      'alter table %I.%I add constraint %I %s on update cascade',
      fk.schema_name, fk.table_name, fk.constraint_name,
      regexp_replace(fk.definition, '\s+on update (no action|restrict|set null|set default)', '', 'i')
    );
  end loop;
end $$;

commit;
