-- =====================================================================
-- Migration: 20261231000200_live_delete   (M29, delete a live lesson)
-- Asked for: Yoav 31.12.2026 13:48 UTC "תן אופציה למחוק שיעור".
--
-- Adds public.live_delete(lesson): the class's teacher (same rule as every other live_* action) deletes one live
-- lesson of any status, with its examples (on delete cascade). If the lesson is still open (live/paused), the
-- class's students get one last message {t: 'meta', st: 'deleted'} on 'l:<class>' so their screen reads the state
-- again (and finds nothing). The class channel 'c:<class>' gets a 'live' ping so class pages drop it from the list.
-- public.live_delete_draft stays as it is (the code now in production still calls it).
--
-- Risk tier: R1. One new function. No table, policy or other function changes. Rows changed by the migration: none.
-- (The function itself deletes rows only when a teacher asks, after a confirm step in the app.)
-- Prerequisite: 20261231000100 (M28).
-- Rollback: docs/db/rollback/20261231000200_live_delete_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261231000100') then
    raise exception 'Run 20261231000100_live_lessons.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261231000200') then
    raise exception '20261231000200 already applied.';
  end if;
end $$;

create or replace function public.live_delete(p_lesson_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons := private.live_lock(p_lesson_id);
begin
  if v.status in ('live', 'paused') then
    perform private.live_emit(v.id, jsonb_build_object('t', 'meta', 'st', 'deleted', 'a', null), true);
  end if;
  delete from public.live_lessons where id = v.id;
  perform private.rt_ping('c:' || v.class_id, 'live');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.live_delete(uuid) from public, anon;
grant execute on function public.live_delete(uuid) to authenticated;

insert into private.applied_migrations (version, name) values ('20261231000200', 'live_delete');

commit;
