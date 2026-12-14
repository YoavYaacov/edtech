-- rollback של M5ב. שורות שכבר נוספו נשארות.
begin;
drop function if exists public.assign_recipients(uuid, uuid[], uuid[]);
delete from private.applied_migrations where version = '20261209000300';
commit;
