-- Rollback for M24 (20261230000400_push_vapid). Removes the function. The Vault secret 'hevanti_push_vapid' is left in
-- place on purpose (devices that turned notifications on are tied to it); delete it by hand only together with
-- rolling back M23, since a new key pair makes every saved device invalid.
begin;
drop function if exists public.push_vapid_keys(jsonb);
delete from private.applied_migrations where version = '20261230000400';
commit;
