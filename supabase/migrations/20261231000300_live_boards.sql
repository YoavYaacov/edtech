-- =====================================================================
-- Migration: 20261231000300_live_boards   (M30, "לוח חי": a whiteboard page in a live lesson + a question beside it)
-- Asked for: Yoav 31.12.2026 13:49 UTC (a clean board like IDROO for maths: pens, colours, shapes, formulas, images)
--            and 13:50 UTC (show a question from the bank beside the board / the code, in maths and in CS).
--
-- What it adds (on top of M28, 20261231000100):
--   * live_lesson_items.kind may now also be 'board' (a whiteboard page). A board's drawing is kept as one row per
--     object (stroke, shape, text, formula, image) in the new table public.live_board_objects, with the teacher's copy
--     (obj, z) and the PUBLIC copy (pub, pub_z) that students see, exactly like the code items' public_* columns:
--     while the lesson is live both move together; while paused only the teacher's copy changes (deleted objects are
--     only marked), and resume publishes everything (private.live_publish_all, replaced below).
--   * public.live_board_push(item, ops): the teacher's drawing in small batches: put (add/replace an object), pts (add
--     points to the stroke being drawn), del, clr. The item's rev grows by one per batch. While live the class gets the
--     same ops on 'l:<class>' ({t: 'board', i, r: new rev, b: the rev it applies to, ops}); a student who does not
--     hold rev b reads the page again with public.live_board(item). A very large batch is sent without its ops (the
--     students read the page instead).
--   * public.live_board(item): one page's objects (the teacher's copy for the teacher, the public copy for students).
--     The objects are NOT in live_state, so the safety-net re-reads of live_state stay small.
--   * live_lessons.side / public_side + public.live_set_side(lesson, question): the question shown beside the board or
--     the code. The database copies ONLY the question's title, text, parts' text and image paths (never a solution,
--     hint, final answer, teacher note or starter code) from a question the teacher owns (question owner or course owner).
--     live_state (replaced below, same signature) returns it: the teacher's copy to the teacher, the public copy to students.
--   * live_create and live_add_item get an optional p_kind ('code' default | 'board'); the old calls still work
--     (named arguments, new argument last with a default). live_create from an earlier lesson and live_duplicate_item
--     also copy a board's objects.
--   * Storage: a new PRIVATE bucket 'live-board' (images on the board, png/jpeg/webp, at most 5 MB; the app sends WebP
--     of at most 1600 px). Path '<class id>/<lesson id>/<uuid>.<ext>'. The class's teacher uploads; the class's
--     students read only images of a lesson that is not a draft. And one new SELECT policy on the existing
--     'question-images' bucket: a student of the class may read the images of the question that is shown publicly in
--     one of the class's live lessons (only paths listed in public_side.paths).
--
-- Risk tier: R1. One new table, two new columns (nullable), one widened CHECK (kind), new functions, five replaced live_*
-- functions (two of them with one more optional argument), a new bucket with its own policies, one new SELECT policy on
-- 'question-images'. No row of any existing table changes.
-- Free plan: Realtime 100 messages/s (the app spaces board batches like code batches, by class size), Storage 1 GB.
-- Prerequisite: 20261231000100 (M28).
-- Rollback: docs/db/rollback/20261231000300_live_boards_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261231000100') then
    raise exception 'Run 20261231000100_live_lessons.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261231000300') then
    raise exception '20261231000300 already applied.';
  end if;
end $$;

-- ---------- 1. columns, kind, table ----------
alter table public.live_lesson_items drop constraint live_lesson_items_kind_check;
alter table public.live_lesson_items add constraint live_lesson_items_kind_check check (kind in ('code', 'board'));

alter table public.live_lessons add column side jsonb, add column public_side jsonb;

create table public.live_board_objects (
  item_id    uuid not null references public.live_lesson_items(id) on delete cascade,
  oid        text not null check (oid ~ '^[A-Za-z0-9_-]{1,40}$'),
  z          double precision not null default 0,
  obj        jsonb not null check (jsonb_typeof(obj) = 'object'),
  pub        jsonb,                                   -- what students see (null = not shown to them)
  pub_z      double precision,
  deleted    boolean not null default false,          -- deleted by the teacher while paused; still public until resume
  updated_at timestamptz not null default now(),
  primary key (item_id, oid)
);
alter table public.live_board_objects enable row level security;
revoke all on public.live_board_objects from public, anon, authenticated;

-- ---------- 2. publishing (replaces M28's version: also the boards and the side question) ----------
create or replace function private.live_publish_all(p_lesson_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.live_lesson_items
     set is_public = true, public_code = code, public_rev = rev, public_at_line = at_line,
         public_highlight = highlight, public_run = last_run
   where lesson_id = p_lesson_id;
  delete from public.live_board_objects o using public.live_lesson_items i
   where o.item_id = i.id and i.lesson_id = p_lesson_id and o.deleted;
  update public.live_board_objects o set pub = o.obj, pub_z = o.z
    from public.live_lesson_items i
   where o.item_id = i.id and i.lesson_id = p_lesson_id and (o.pub is distinct from o.obj or o.pub_z is distinct from o.z);
  update public.live_lessons set public_active_item_id = active_item_id, public_side = side where id = p_lesson_id;
end;
$$;

-- ---------- 3. reading ----------
-- live_state: as in M28, plus the side question (the teacher's copy for the teacher, the public copy for students)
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
      'course_id', (select course_id from public.classes where id = v.class_id),
      'side', case when v_manage then v.side else v.public_side end),
    'items', coalesce((select jsonb_agg(private.live_item_json(i, v_manage) order by i.position, i.created_at)
      from public.live_lesson_items i where i.lesson_id = v.id and (v_manage or i.is_public)), '[]'::jsonb));
end;
$$;

-- one board page: { ok, rev, objects: [{id, z, v}] } in drawing order
create or replace function public.live_board(p_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  i public.live_lesson_items;
  v public.live_lessons;
  v_manage boolean;
begin
  if (select auth.uid()) is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into i from public.live_lesson_items where id = p_item_id;
  if i.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select * into v from public.live_lessons where id = i.lesson_id;
  if not private.live_can_view(v.class_id) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  v_manage := private.live_can_manage(v.class_id);
  if not v_manage and (v.status = 'draft' or not i.is_public) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_manage then
    return jsonb_build_object('ok', true, 'rev', i.rev, 'objects', coalesce((select jsonb_agg(jsonb_build_object('id', o.oid, 'z', o.z, 'v', o.obj) order by o.z, o.oid)
      from public.live_board_objects o where o.item_id = i.id and not o.deleted), '[]'::jsonb));
  end if;
  return jsonb_build_object('ok', true, 'rev', i.public_rev, 'objects', coalesce((select jsonb_agg(jsonb_build_object('id', o.oid, 'z', o.pub_z, 'v', o.pub) order by o.pub_z, o.oid)
    from public.live_board_objects o where o.item_id = i.id and o.pub is not null), '[]'::jsonb));
end;
$$;

-- ---------- 4. drawing ----------
-- p_ops: [{o: 'put', id, z, v: {...}} | {o: 'pts', id, p: [x, y, …]} | {o: 'del', id} | {o: 'clr'}], at most 300 ops.
-- A batch that breaks a rule changes nothing and answers {ok: false, reason} (the app never retries those).
create or replace function public.live_board_push(p_item_id uuid, p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i public.live_lesson_items := private.live_lock_item(p_item_id);
  v public.live_lessons;
  v_live boolean;
  op jsonb;
  v_o text;
  v_id text;
  v_new integer := 0;
  v_old_pub integer := i.public_rev;
  v_msg jsonb;
  v_seq bigint;
begin
  if i.kind <> 'board' then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 or jsonb_array_length(p_ops) > 300 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  if length(p_ops::text) > 400000 then return jsonb_build_object('ok', false, 'reason', 'too_long'); end if;
  select * into v from public.live_lessons where id = i.lesson_id;
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  v_live := v.status = 'live';

  -- check every op first
  for op in select value from jsonb_array_elements(p_ops) loop
    if jsonb_typeof(op) <> 'object' then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
    v_o := op->>'o';
    if v_o is null or v_o not in ('put', 'pts', 'del', 'clr') then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
    if v_o <> 'clr' and coalesce(op->>'id', '') !~ '^[A-Za-z0-9_-]{1,40}$' then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
    if v_o = 'put' then
      if jsonb_typeof(op->'v') is distinct from 'object' or (op ? 'z' and jsonb_typeof(op->'z') <> 'number') then
        return jsonb_build_object('ok', false, 'reason', 'invalid_input');
      end if;
      if length((op->'v')::text) > 120000 then return jsonb_build_object('ok', false, 'reason', 'too_long'); end if;
      v_new := v_new + 1;
    elsif v_o = 'pts' and (jsonb_typeof(op->'p') is distinct from 'array' or jsonb_array_length(op->'p') > 4000) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_input');
    end if;
  end loop;
  if (select count(*) from public.live_board_objects where item_id = i.id) + v_new > 5000 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;

  -- apply them in order
  for op in select value from jsonb_array_elements(p_ops) loop
    v_o := op->>'o';
    v_id := op->>'id';
    if v_o = 'put' then
      insert into public.live_board_objects as o (item_id, oid, z, obj, pub, pub_z)
      values (i.id, v_id, coalesce((op->>'z')::double precision, 0), op->'v',
              case when v_live then op->'v' end, case when v_live then coalesce((op->>'z')::double precision, 0) end)
      on conflict (item_id, oid) do update
        set z = excluded.z, obj = excluded.obj, deleted = false, updated_at = now(),
            pub = case when v_live then excluded.obj else o.pub end,
            pub_z = case when v_live then excluded.z else o.pub_z end;
    elsif v_o = 'pts' then
      update public.live_board_objects o
         set obj = jsonb_set(o.obj, '{p}', coalesce(o.obj->'p', '[]'::jsonb) || (op->'p')),
             pub = case when v_live then jsonb_set(o.obj, '{p}', coalesce(o.obj->'p', '[]'::jsonb) || (op->'p')) else o.pub end,
             updated_at = now()
       where o.item_id = i.id and o.oid = v_id and not o.deleted and o.obj->>'k' = 's'
         and jsonb_array_length(coalesce(o.obj->'p', '[]'::jsonb)) + jsonb_array_length(op->'p') <= 20000;
    elsif v_o = 'del' then
      if v_live then
        delete from public.live_board_objects where item_id = i.id and oid = v_id;
      else
        delete from public.live_board_objects where item_id = i.id and oid = v_id and pub is null;
        update public.live_board_objects set deleted = true, updated_at = now() where item_id = i.id and oid = v_id;
      end if;
    else -- clr
      if v_live then
        delete from public.live_board_objects where item_id = i.id;
      else
        delete from public.live_board_objects where item_id = i.id and pub is null;
        update public.live_board_objects set deleted = true, updated_at = now() where item_id = i.id;
      end if;
    end if;
  end loop;

  update public.live_lesson_items set rev = rev + 1, updated_at = now() where id = i.id returning * into i;
  if v_live then
    update public.live_lesson_items set is_public = true, public_rev = rev where id = i.id;
    v_msg := jsonb_build_object('t', 'board', 'i', i.id, 'r', i.rev, 'b', v_old_pub);
    if length(p_ops::text) <= 60000 then v_msg := v_msg || jsonb_build_object('ops', p_ops); end if;
    v_seq := private.live_emit(v.id, v_msg);
  end if;
  return jsonb_build_object('ok', true, 'rev', i.rev, 'seq', v_seq);
end;
$$;

-- ---------- 5. the question beside the board / the code ----------
-- p_question_id null: no question. Otherwise a question the teacher owns (question owner or course owner).
create or replace function public.live_set_side(p_lesson_id uuid, p_question_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.live_lessons := private.live_lock(p_lesson_id);
  v_uid uuid := (select auth.uid());
  q public.questions;
  v_side jsonb;
begin
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if p_question_id is not null then
    select qq.* into q from public.questions qq left join public.courses co on co.id = qq.course_id
     where qq.id = p_question_id and (qq.owner_id = v_uid or co.owner_id = v_uid);
    if q.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    v_side := jsonb_build_object(
      'q', q.id, 'title', q.title, 'body', q.body_md, 'type', q.question_type,
      'images', coalesce((select jsonb_agg(jsonb_build_object('path', im.path, 'w', im.width, 'h', im.height, 'alt', im.alt_text) order by im.position)
        from public.question_images im where im.question_id = q.id), '[]'::jsonb),
      'parts', coalesce((select jsonb_agg(jsonb_build_object('label', p.label, 'body', p.body_md,
          'images', coalesce((select jsonb_agg(jsonb_build_object('path', pi.path, 'w', pi.width, 'h', pi.height, 'alt', pi.alt_text) order by pi.position)
            from public.question_part_images pi where pi.part_id = p.id), '[]'::jsonb)) order by p.position)
        from public.question_parts p where p.question_id = q.id), '[]'::jsonb));
    v_side := v_side || jsonb_build_object('paths',
      coalesce((select jsonb_agg(im.path) from public.question_images im where im.question_id = q.id), '[]'::jsonb)
      || coalesce((select jsonb_agg(pi.path) from public.question_part_images pi where pi.question_id = q.id), '[]'::jsonb));
    if length(v_side::text) > 200000 then return jsonb_build_object('ok', false, 'reason', 'too_long'); end if;
  end if;
  update public.live_lessons set side = v_side, updated_at = now(),
         public_side = case when v.status = 'live' then v_side else public_side end
   where id = v.id;
  if v.status = 'live' then perform private.live_meta(v.id); end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- 6. creating pages (replaces M28's versions; one optional argument more) ----------
drop function public.live_create(uuid, text, text, text, text, uuid, text);
create function public.live_create(p_class_id uuid, p_title text, p_language text, p_code text,
                                   p_status text default 'live', p_from uuid default null, p_item_title text default null,
                                   p_kind text default 'code')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_item uuid;
  v_open uuid;
  v_from public.live_lessons;
  r public.live_lesson_items;
  v_new uuid;
  n integer := 0;
begin
  if (select auth.uid()) is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not private.live_can_manage(p_class_id) then raise exception 'Class not found' using errcode = 'P0002'; end if;
  if coalesce(p_status, 'live') not in ('live', 'draft') or coalesce(p_language, 'java') not in ('java', 'csharp')
     or coalesce(p_kind, 'code') not in ('code', 'board') or length(coalesce(p_code, '')) > 60000 then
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

  insert into public.live_lessons (class_id, owner_id, title, status, started_at, side)
  values (p_class_id, (select auth.uid()), left(btrim(coalesce(p_title, '')), 120), p_status,
          case when p_status = 'live' then now() end, v_from.side)
  returning id into v_id;

  if v_from.id is not null then
    for r in select * from public.live_lesson_items where lesson_id = v_from.id order by position, created_at loop
      insert into public.live_lesson_items (lesson_id, position, kind, title, language, data, code, base_code)
      values (v_id, n, r.kind, r.title, r.language, r.data, r.code, r.base_code) returning id into v_new;
      insert into public.live_board_objects (item_id, oid, z, obj)
      select v_new, o.oid, o.z, o.obj from public.live_board_objects o where o.item_id = r.id and not o.deleted;
      n := n + 1;
    end loop;
  end if;
  if not exists (select 1 from public.live_lesson_items where lesson_id = v_id) then
    insert into public.live_lesson_items (lesson_id, position, kind, title, language, code, base_code)
    values (v_id, 0, coalesce(p_kind, 'code'), left(btrim(coalesce(p_item_title, '')), 80), coalesce(p_language, 'java'),
            coalesce(p_code, ''), coalesce(p_code, ''));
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

drop function public.live_add_item(uuid, text, text, text);
create function public.live_add_item(p_lesson_id uuid, p_title text, p_language text, p_code text, p_kind text default 'code')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.live_lessons := private.live_lock(p_lesson_id);
  v_id uuid;
begin
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if coalesce(p_language, 'java') not in ('java', 'csharp') or coalesce(p_kind, 'code') not in ('code', 'board')
     or length(coalesce(p_code, '')) > 60000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  if (select count(*) from public.live_lesson_items where lesson_id = v.id) >= 30 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  insert into public.live_lesson_items (lesson_id, position, kind, title, language, code, base_code, is_public, public_code)
  values (v.id, coalesce((select max(position) + 1 from public.live_lesson_items where lesson_id = v.id), 0), coalesce(p_kind, 'code'),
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

-- a copy right after it (its title comes from the app); a board page is copied with its drawing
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
  insert into public.live_board_objects (item_id, oid, z, obj, pub, pub_z)
  select v_id, o.oid, o.z, o.obj, case when v.status = 'live' then o.obj end, case when v.status = 'live' then o.z end
    from public.live_board_objects o where o.item_id = i.id and not o.deleted;
  update public.live_lessons set active_item_id = v_id,
         public_active_item_id = case when v.status = 'live' then v_id else public_active_item_id end
   where id = v.id;
  perform private.live_meta(v.id);
  return jsonb_build_object('ok', true, 'item_id', v_id);
end;
$$;

-- ---------- 7. grants ----------
revoke all on function public.live_board(uuid), public.live_board_push(uuid, jsonb), public.live_set_side(uuid, uuid),
  public.live_create(uuid, text, text, text, text, uuid, text, text), public.live_add_item(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.live_board(uuid), public.live_board_push(uuid, jsonb), public.live_set_side(uuid, uuid),
  public.live_create(uuid, text, text, text, text, uuid, text, text), public.live_add_item(uuid, text, text, text, text)
  to authenticated;

-- ---------- 8. storage: board images (new private bucket) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('live-board', 'live-board', false, 5242880, array['image/png', 'image/jpeg', 'image/webp']);

-- '<class id>/<lesson id>/<uuid>.<png|jpg|webp>' → (class, lesson), or nulls
create or replace function private.live_board_path(p_name text, out class_id uuid, out lesson_id uuid)
language plpgsql immutable set search_path = '' as $$
declare v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  if p_name ~ ('^' || v_uuid || '/' || v_uuid || '/' || v_uuid || '\.(png|jpg|webp)$') then
    class_id := split_part(p_name, '/', 1)::uuid;
    lesson_id := split_part(p_name, '/', 2)::uuid;
  end if;
end;
$$;

create or replace function private.live_board_upload_ok(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from private.live_board_path(p_name) p join public.live_lessons l on l.id = p.lesson_id and l.class_id = p.class_id
    where private.live_can_manage(l.class_id))
$$;

create or replace function private.live_board_readable(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from private.live_board_path(p_name) p join public.live_lessons l on l.id = p.lesson_id and l.class_id = p.class_id
    where private.live_can_manage(l.class_id) or (l.status <> 'draft' and private.live_can_view(l.class_id)))
$$;

-- a question image shown publicly beside a live lesson of the student's class
create or replace function private.live_question_image_ok(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.live_lessons l
    where l.public_side is not null and l.status <> 'draft' and (l.public_side->'paths') ? p_name and private.live_can_view(l.class_id))
$$;

revoke all on function private.live_board_path(text), private.live_board_upload_ok(text), private.live_board_readable(text),
  private.live_question_image_ok(text) from public, anon;
grant execute on function private.live_board_path(text), private.live_board_upload_ok(text), private.live_board_readable(text),
  private.live_question_image_ok(text) to authenticated;

create policy "live-board: teacher uploads to own class lesson" on storage.objects for insert to authenticated
  with check (bucket_id = 'live-board' and private.live_board_upload_ok(name));
create policy "live-board: teacher and class read" on storage.objects for select to authenticated
  using (bucket_id = 'live-board' and private.live_board_readable(name));
create policy "live-board: teacher deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'live-board' and private.live_board_upload_ok(name));
create policy "question-images: live lesson shows the question" on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and private.live_question_image_ok(name));

insert into private.applied_migrations (version, name) values ('20261231000300', 'live_boards');

commit;
