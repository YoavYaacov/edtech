-- Rollback for M22 (20261230000200_push_subscriptions). Removes only the objects M22 added.
-- Loses: the list of devices that turned on phone notifications (users turn them on again). No other data is touched.
-- Before running: remove or disable the chat-push Edge Function call (the app ignores a failing call, so this is optional).
begin;
drop function if exists public.chat_push_targets(uuid, uuid);
drop function if exists public.remove_push_subscription(text);
drop function if exists public.save_push_subscription(text, text, text, text);
drop table if exists private.push_sent;
drop table if exists public.push_subscriptions;
delete from private.applied_migrations where version = '20261230000200';
commit;
