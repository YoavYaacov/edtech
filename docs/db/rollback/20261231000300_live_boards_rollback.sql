-- Rollback for 20261231000300_live_boards (M30, live boards + the question beside the board).
-- Takes the board pages away (every board page and its drawing is LOST: export them first if they matter), drops the
-- new table, columns, functions and policies, restores the five M28 functions exactly as M28 made them, and removes the
-- ledger row. The 'live-board' bucket is removed only when empty (Supabase does not delete stored files from SQL:
-- empty it in the Dashboard first, otherwise the bucket simply stays, harmless and unreachable).
begin;
drop policy if exists "live-board: teacher uploads to own class lesson" on storage.objects;
drop policy if exists "live-board: teacher and class read" on storage.objects;
drop policy if exists "live-board: teacher deletes" on storage.objects;
drop policy if exists "question-images: live lesson shows the question" on storage.objects;
delete from storage.buckets where id = 'live-board' and not exists (select 1 from storage.objects where bucket_id = 'live-board');
drop function if exists public.live_board(uuid), public.live_board_push(uuid, jsonb), public.live_set_side(uuid, uuid),
  private.live_board_upload_ok(text), private.live_board_readable(text), private.live_question_image_ok(text), private.live_board_path(text);
drop table if exists public.live_board_objects;
-- an active board page moves the lesson to its first remaining example (a lesson that only had board pages is deleted)
update public.live_lessons l set active_item_id = null, public_active_item_id = null
 where exists (select 1 from public.live_lesson_items i where i.lesson_id = l.id and i.kind = 'board');
delete from public.live_lesson_items where kind = 'board';
delete from public.live_lessons l where not exists (select 1 from public.live_lesson_items i where i.lesson_id = l.id);
update public.live_lessons l set
  active_item_id = (select id from public.live_lesson_items i where i.lesson_id = l.id order by position limit 1),
  public_active_item_id = (select id from public.live_lesson_items i where i.lesson_id = l.id and i.is_public order by position limit 1)
 where active_item_id is null;
alter table public.live_lesson_items drop constraint live_lesson_items_kind_check;
alter table public.live_lesson_items add constraint live_lesson_items_kind_check check (kind in ('code'));
alter table public.live_lessons drop column side, drop column public_side;
drop function public.live_create(uuid, text, text, text, text, uuid, text, text);
drop function public.live_add_item(uuid, text, text, text, text);

-- the M28 versions, unchanged
create or replace function private.live_publish_all(p_lesson_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.live_lesson_items
     set is_public = true, public_code = code, public_rev = rev, public_at_line = at_line,
         public_highlight = highlight, public_run = last_run
   where lesson_id = p_lesson_id;
  update public.live_lessons set public_active_item_id = active_item_id where id = p_lesson_id;
end;
$$;


create or replace function public.live_state(p_lesson_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v public.live_lessons;
  v_manage boolean;
begin
  if (select auth.uid()) is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v from public.live_lessons where id = p_lesson_id;
  if v.id is null or not private.live_can_view(v.class_id) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  v_manage := private.live_can_manage(v.class_id);
  if not v_manage and v.status = 'draft' then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object(
    'ok', true, 'can_manage', v_manage,
    'lesson', jsonb_build_object('id', v.id, 'class_id', v.class_id, 'title', v.title, 'mode', v.mode, 'status', v.status, 'seq', v.seq,
      'active_item_id', case when v_manage then v.active_item_id else v.public_active_item_id end,
      'started_at', v.started_at, 'ended_at', v.ended_at, 'created_at', v.created_at,
      'class_title', (select title from public.classes where id = v.class_id),
      'members', case when v_manage then (select count(*) from public.class_students where class_id = v.class_id) end,
      'course_id', (select course_id from public.classes where id = v.class_id)),
    'items', coalesce((select jsonb_agg(private.live_item_json(i, v_manage) order by i.position, i.created_at)
      from public.live_lesson_items i where i.lesson_id = v.id and (v_manage or i.is_public)), '[]'::jsonb));
end;
$$;


create or replace function public.live_create(p_class_id uuid, p_title text, p_language text, p_code text,
                                              p_status text default 'live', p_from uuid default null, p_item_title text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_item uuid;
  v_open uuid;
  v_from public.live_lessons;
begin
  if (select auth.uid()) is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not private.live_can_manage(p_class_id) then raise exception 'Class not found' using errcode = 'P0002'; end if;
  if coalesce(p_status, 'live') not in ('live', 'draft') or coalesce(p_language, 'java') not in ('java', 'csharp')
     or length(coalesce(p_code, '')) > 60000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  if p_status = 'live' then
    select id into v_open from public.live_lessons where class_id = p_class_id and status in ('live', 'paused');
    if v_open is not null then return jsonb_build_object('ok', false, 'reason', 'already_live', 'lesson_id', v_open); end if;
  end if;
  if p_from is not null then
    select * into v_from from public.live_lessons where id = p_from;
    if v_from.id is null or not private.live_can_manage(v_from.class_id) then raise exception 'Live lesson not found' using errcode = 'P0002'; end if;
  end if;

  insert into public.live_lessons (class_id, owner_id, title, status, started_at)
  values (p_class_id, (select auth.uid()), left(btrim(coalesce(p_title, '')), 120), p_status,
          case when p_status = 'live' then now() end)
  returning id into v_id;

  if v_from.id is not null then
    insert into public.live_lesson_items (lesson_id, position, kind, title, language, data, code, base_code)
    select v_id, row_number() over (order by i.position, i.created_at) - 1, i.kind, i.title, i.language, i.data, i.code, i.base_code
    from public.live_lesson_items i where i.lesson_id = v_from.id;
  end if;
  if not exists (select 1 from public.live_lesson_items where lesson_id = v_id) then
    insert into public.live_lesson_items (lesson_id, position, title, language, code, base_code)
    values (v_id, 0, left(btrim(coalesce(p_item_title, '')), 80), coalesce(p_language, 'java'), coalesce(p_code, ''), coalesce(p_code, ''));
  end if;
  select id into v_item from public.live_lesson_items where lesson_id = v_id order by position limit 1;
  update public.live_lessons set active_item_id = v_item where id = v_id;
  if p_status = 'live' then
    perform private.live_publish_all(v_id);
    perform private.rt_ping('c:' || p_class_id, 'live');
  end if;
  return jsonb_build_object('ok', true, 'lesson_id', v_id);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'already_live');
end;
$$;


create or replace function public.live_add_item(p_lesson_id uuid, p_title text, p_language text, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.live_lessons := private.live_lock(p_lesson_id);
  v_id uuid;
begin
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if coalesce(p_language, 'java') not in ('java', 'csharp') or length(coalesce(p_code, '')) > 60000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  if (select count(*) from public.live_lesson_items where lesson_id = v.id) >= 30 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  insert into public.live_lesson_items (lesson_id, position, title, language, code, base_code, is_public, public_code)
  values (v.id, coalesce((select max(position) + 1 from public.live_lesson_items where lesson_id = v.id), 0),
          left(btrim(coalesce(p_title, '')), 80), coalesce(p_language, 'java'), coalesce(p_code, ''), coalesce(p_code, ''),
          v.status = 'live', case when v.status = 'live' then coalesce(p_code, '') else '' end)
  returning id into v_id;
  update public.live_lessons set active_item_id = v_id,
         public_active_item_id = case when v.status = 'live' then v_id else public_active_item_id end
   where id = v.id;
  perform private.live_meta(v.id);
  return jsonb_build_object('ok', true, 'item_id', v_id);
end;
$$;


create or replace function public.live_duplicate_item(p_item_id uuid, p_title text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i public.live_lesson_items := private.live_lock_item(p_item_id);
  v public.live_lessons;
  v_id uuid;
begin
  select * into v from public.live_lessons where id = i.lesson_id;
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if (select count(*) from public.live_lesson_items where lesson_id = v.id) >= 30 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  update public.live_lesson_items set position = position + 1 where lesson_id = v.id and position > i.position;
  insert into public.live_lesson_items (lesson_id, position, kind, title, language, data, code, base_code, is_public, public_code, public_rev)
  values (v.id, i.position + 1, i.kind, left(btrim(coalesce(p_title, i.title)), 80), i.language, i.data, i.code, i.base_code,
          v.status = 'live', case when v.status = 'live' then i.code else '' end, 0)
  returning id into v_id;
  update public.live_lessons set active_item_id = v_id,
         public_active_item_id = case when v.status = 'live' then v_id else public_active_item_id end
   where id = v.id;
  perform private.live_meta(v.id);
  return jsonb_build_object('ok', true, 'item_id', v_id);
end;
$$;


revoke all on function public.live_create(uuid, text, text, text, text, uuid, text), public.live_add_item(uuid, text, text, text) from public, anon;
grant execute on function public.live_create(uuid, text, text, text, text, uuid, text), public.live_add_item(uuid, text, text, text) to authenticated;
delete from private.applied_migrations where version = '20261231000300';
commit;
