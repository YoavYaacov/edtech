-- Rollback for 20261231000100_live_lessons (M28, live lessons). Drops the realtime policy, the functions and the
-- two tables (every live lesson and its examples are lost; take the backup in the M28 backup folder first),
-- and removes the ledger row. Nothing else was changed by M28.
begin;
drop policy if exists hevanti_live_listen on realtime.messages;
drop policy if exists hevanti_live_presence on realtime.messages; -- only in an early test build
drop function if exists public.live_state(uuid), public.live_list(uuid),
  public.live_create(uuid, text, text, text, text, uuid, text), public.live_set_status(uuid, text),
  public.live_set_title(uuid, text), public.live_add_item(uuid, text, text, text), public.live_duplicate_item(uuid, text),
  public.live_update_item(uuid, text, text), public.live_reorder_items(uuid, uuid[]), public.live_delete_item(uuid),
  public.live_set_active(uuid, uuid), public.live_push(uuid, text, integer, integer[], jsonb), public.live_push_run(uuid, jsonb),
  public.live_set_base(uuid, text), public.live_delete_draft(uuid);
drop function if exists private.live_item_json(public.live_lesson_items, boolean), private.live_publish_all(uuid),
  private.live_meta(uuid, boolean), private.live_emit(uuid, jsonb, boolean), private.live_lock_item(uuid),
  private.live_lock(uuid), private.live_topic_ok(text), private.live_can_view(uuid), private.live_can_manage(uuid);
drop table if exists public.live_lesson_items;
drop table if exists public.live_lessons;
delete from private.applied_migrations where version = '20261231000100';
commit;
