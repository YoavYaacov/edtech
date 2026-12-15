-- Rollback for 20261215000300_chat (M11). Removes the chat completely, INCLUDING every chat message.
-- Nothing else depends on these objects; no existing table, function or policy was changed by M11.
begin;
do $$ begin
  if not exists (select 1 from private.applied_migrations where version = '20261215000300') then
    raise exception 'Migration 20261215000300 is not applied.';
  end if;
end $$;
drop function public.my_chat_unread();
drop function public.my_chats();
drop function public.open_chat(text, uuid);
drop function public.chat_thread_info(uuid);
drop function public.chat_feed(uuid, timestamptz, timestamptz, integer);
drop function public.send_chat_message(uuid, text);
drop function public.mark_chat_read(uuid);
drop function public.delete_chat_message(uuid);
drop function public.set_chat_message_pinned(uuid, boolean);
drop function public.set_chat_muted(uuid, boolean);
drop function public.set_chat_write_block(uuid, uuid, boolean);
drop function public.report_chat_message(uuid);
drop function public.dismiss_chat_reports(uuid);
drop function public.get_chat_settings();
drop function public.set_chat_retention(integer);
drop function public.chat_purge_expired();
drop function private.chat_message_json(public.chat_messages, text, uuid);
drop function private.chat_months(uuid);
drop function private.chat_cutoff(integer);
drop function private.chat_access(uuid);
drop table public.chat_reports, public.chat_write_blocks, public.chat_reads, public.chat_settings, public.chat_messages, public.chat_threads;
delete from private.applied_migrations where version = '20261215000300';
commit;
