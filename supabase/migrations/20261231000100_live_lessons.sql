-- =====================================================================
-- Migration: 20261231000100_live_lessons   (M28, "שיעור חי": live coding lesson for a class)
-- Asked for: Yoav 30.12.2026 22:38 UTC, full spec in the task thread ("פיתוח מודול ״שיעור חי״ במערכת הבנתי").
--
-- What it adds:
--   * public.live_lessons: one live lesson of one class (draft = prepared, not shown | live | paused | ended).
--     At most one live/paused lesson per class. `mode` is 'teach' only for now (future: practice, check, solutions).
--   * public.live_lesson_items: the lesson's items in order. `kind` is 'code' only for now (future: question, lesson,
--     text, image); `data` is free for those kinds. A code item keeps the teacher's copy (code, rev, highlight, at_line,
--     last_run) and a PUBLIC copy (public_*), which is what students see. While the lesson is live both move together;
--     while it is paused only the teacher's copy changes, and resume publishes everything.
--   * No table policies at all: tables are reached only through the SECURITY DEFINER functions below.
--     Writes: only the class's teacher (class owner or course owner). Reads (live_state, live_list): the teacher sees
--     everything; a student of the class sees only the public copy, never a draft lesson and never base code.
--   * Realtime (same mechanism as M21): every visible change is sent from the database with realtime.send on the
--     PRIVATE topic 'l:<class id>', event 'live'. Payload: {t: 'code'|'run'|'meta', l: lesson, s: seq, ts, ...}. A code
--     message carries the edit against the previous version ({d, b}) when that is smaller, else the whole code ({c}).
--     A late or reconnected student reads the latest state (live_state) and applies the next messages; `seq` grows by
--     one per message, and a gap (or an edit against a version the student does not hold) makes the client read again.
--     Listening: the class's teacher and students (policy below). Sending from a browser (broadcast or presence): not
--     allowed. (No viewer count by presence for now: the free plan allows only 20 presence messages/s.)
--     (Free-plan Realtime limits, 30.12.2026: 100 messages/s per project, each delivered copy counts; the app spaces its
--     sends by the class size so a class of 40 stays well under it. Measured locally: docs/db/tests/realtime-load/.)
--   * On a status change the class channel 'c:<class id>' also gets a 'live' ping (M21), so class pages show
--     "live now" without polling.
--
-- Risk tier: R1. Two new tables, new functions, one new SELECT policy on realtime.messages (no INSERT policy). No change to any existing table, function, trigger or policy. Rows changed: none.
-- Prerequisite: 20261230000100 (M21, realtime pings: private.rt_ping, private.rt_can_listen).
-- Rollback: docs/db/rollback/20261231000100_live_lessons_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261230000100') then
    raise exception 'Run 20261230000100_realtime_pings.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261231000100') then
    raise exception '20261231000100 already applied.';
  end if;
end $$;

-- ---------- 1. tables ----------
create table public.live_lessons (
  id                    uuid primary key default gen_random_uuid(),
  class_id              uuid not null references public.classes(id) on delete cascade,
  owner_id              uuid not null,
  title                 text not null default '' check (char_length(title) <= 120),
  mode                  text not null default 'teach' check (mode in ('teach')),
  status                text not null default 'draft' check (status in ('draft', 'live', 'paused', 'ended')),
  active_item_id        uuid,
  public_active_item_id uuid,
  seq                   bigint not null default 0,
  started_at            timestamptz,
  ended_at              timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create unique index live_lessons_one_open on public.live_lessons (class_id) where status in ('live', 'paused');
create index live_lessons_class on public.live_lessons (class_id, created_at desc);

create table public.live_lesson_items (
  id               uuid primary key default gen_random_uuid(),
  lesson_id        uuid not null references public.live_lessons(id) on delete cascade,
  position         integer not null default 0,
  kind             text not null default 'code' check (kind in ('code')),
  title            text not null default '' check (char_length(title) <= 80),
  language         text not null default 'java' check (language in ('java', 'csharp')),
  data             jsonb not null default '{}'::jsonb,
  code             text not null default '' check (length(code) <= 60000),
  base_code        text check (base_code is null or length(base_code) <= 60000),
  rev              integer not null default 0,
  at_line          integer,
  highlight        integer[] not null default '{}',
  last_run         jsonb,
  is_public        boolean not null default false,
  public_code      text not null default '',
  public_rev       integer not null default 0,
  public_at_line   integer,
  public_highlight integer[] not null default '{}',
  public_run       jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index live_lesson_items_lesson on public.live_lesson_items (lesson_id, position);

alter table public.live_lessons enable row level security;
alter table public.live_lesson_items enable row level security;
revoke all on public.live_lessons, public.live_lesson_items from public, anon, authenticated;

-- ---------- 2. who may do what ----------
create or replace function private.live_can_manage(p_class_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.classes c left join public.courses co on co.id = c.course_id
    where c.id = p_class_id and (c.owner_id = (select auth.uid()) or co.owner_id = (select auth.uid())))
$$;

create or replace function private.live_can_view(p_class_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (private.live_can_manage(p_class_id) or exists (
    select 1 from public.classes c
    where c.id = p_class_id
      and (c.personal_student_id = (select auth.uid())
           or exists (select 1 from public.class_students cs where cs.class_id = c.id and cs.student_id = (select auth.uid())))))
$$;

-- topic 'l:<class id>' → may listen
create or replace function private.live_topic_ok(p_topic text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_topic ~ '^l:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.live_can_view(substr(p_topic, 3)::uuid)
    else false
  end
$$;

-- the lesson, locked, if the caller manages its class (else an error the app shows as "not allowed")
create or replace function private.live_lock(p_lesson_id uuid)
returns public.live_lessons language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons;
begin
  if (select auth.uid()) is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v from public.live_lessons where id = p_lesson_id for update;
  if v.id is null or not private.live_can_manage(v.class_id) then
    raise exception 'Live lesson not found' using errcode = 'P0002';
  end if;
  return v;
end;
$$;

create or replace function private.live_lock_item(p_item_id uuid)
returns public.live_lesson_items language plpgsql security definer set search_path = '' as $$
declare v_lesson uuid; v public.live_lesson_items;
begin
  select lesson_id into v_lesson from public.live_lesson_items where id = p_item_id;
  if v_lesson is null then raise exception 'Live lesson not found' using errcode = 'P0002'; end if;
  perform private.live_lock(v_lesson);
  select * into v from public.live_lesson_items where id = p_item_id for update;
  return v;
end;
$$;

-- ---------- 3. sending ----------
-- One message on the lesson's topic. Sent only while the lesson is live or paused (force: the status change itself).
-- seq grows only with a message, so a student who sees a gap knows a message was lost and reads the state again.
create or replace function private.live_emit(p_lesson_id uuid, p_payload jsonb, p_force boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons;
begin
  select * into v from public.live_lessons where id = p_lesson_id;
  if v.id is null or (v.status not in ('live', 'paused') and not p_force) then return null; end if;
  update public.live_lessons set seq = seq + 1, updated_at = now() where id = p_lesson_id returning seq into v.seq;
  begin
    perform realtime.send(p_payload || jsonb_build_object('l', p_lesson_id, 's', v.seq,
      'ts', floor(extract(epoch from clock_timestamp()) * 1000)::bigint), 'live', 'l:' || v.class_id, true);
  exception when others then
    raise warning 'live_emit: %', sqlerrm;                         -- never fails the teacher's write
  end;
  return v.seq;
end;
$$;

-- the "something changed" message: students read the state again (rare: tabs, titles, status)
create or replace function private.live_meta(p_lesson_id uuid, p_force boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons;
begin
  select * into v from public.live_lessons where id = p_lesson_id;
  perform private.live_emit(p_lesson_id, jsonb_build_object('t', 'meta', 'st', v.status, 'a', v.public_active_item_id), p_force);
end;
$$;

-- live (or ending): the public copy becomes the teacher's copy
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

-- ---------- 4. reading ----------
create or replace function private.live_item_json(i public.live_lesson_items, p_manage boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p_manage then jsonb_build_object(
      'id', i.id, 'position', i.position, 'kind', i.kind, 'title', i.title, 'language', i.language, 'data', i.data,
      'code', i.code, 'base_code', i.base_code, 'rev', i.rev, 'at_line', i.at_line, 'highlight', to_jsonb(i.highlight),
      'run', i.last_run, 'is_public', i.is_public)
    else jsonb_build_object(
      'id', i.id, 'position', i.position, 'kind', i.kind, 'title', i.title, 'language', i.language, 'data', i.data,
      'code', i.public_code, 'rev', i.public_rev, 'at_line', i.public_at_line, 'highlight', to_jsonb(i.public_highlight),
      'run', i.public_run)
  end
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

-- a class's lessons, newest first (a student never sees drafts)
create or replace function public.live_list(p_class_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_manage boolean;
begin
  if (select auth.uid()) is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not private.live_can_view(p_class_id) then return '[]'::jsonb; end if;
  v_manage := private.live_can_manage(p_class_id);
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'status', l.status,
      'started_at', l.started_at, 'ended_at', l.ended_at, 'created_at', l.created_at,
      'items', (select count(*) from public.live_lesson_items i where i.lesson_id = l.id and (v_manage or i.is_public)))
      order by (l.status in ('live', 'paused')) desc, coalesce(l.started_at, l.created_at) desc)
    from public.live_lessons l where l.class_id = p_class_id and (v_manage or l.status <> 'draft')), '[]'::jsonb);
end;
$$;

-- ---------- 5. the teacher's actions ----------
-- p_status: 'live' (start broadcasting now) or 'draft' (prepare). p_from: copy the examples of an earlier lesson of a class
-- the teacher manages (each example starts at its final code, with its starting point kept for "back to the start").
-- Otherwise one example with p_code (the app makes it: empty program, a question's starter code, or pasted code).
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

-- start / pause / resume / end
create or replace function public.live_set_status(p_lesson_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons := private.live_lock(p_lesson_id);
begin
  if p_status not in ('live', 'paused', 'ended') then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if p_status = 'paused' and v.status <> 'live' then return jsonb_build_object('ok', false, 'reason', 'not_live'); end if;
  if v.status = p_status then return jsonb_build_object('ok', true, 'status', v.status); end if;
  update public.live_lessons
     set status = p_status,
         started_at = coalesce(started_at, case when p_status in ('live', 'ended') then now() end),
         ended_at = case when p_status = 'ended' then now() end,
         updated_at = now()
   where id = p_lesson_id;
  if p_status in ('live', 'ended') then perform private.live_publish_all(p_lesson_id); end if;
  perform private.live_meta(p_lesson_id, true);
  perform private.rt_ping('c:' || v.class_id, 'live');
  return jsonb_build_object('ok', true, 'status', p_status);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'already_live');
end;
$$;

create or replace function public.live_set_title(p_lesson_id uuid, p_title text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons := private.live_lock(p_lesson_id);
begin
  update public.live_lessons set title = left(btrim(coalesce(p_title, '')), 120), updated_at = now() where id = v.id;
  perform private.live_meta(v.id);
  if v.status in ('live', 'paused') then perform private.rt_ping('c:' || v.class_id, 'live'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- a new example at the end, made the active one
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

-- a copy right after it (its title comes from the app)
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

-- title and/or language of one example (null = unchanged)
create or replace function public.live_update_item(p_item_id uuid, p_title text default null, p_language text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.live_lesson_items := private.live_lock_item(p_item_id);
begin
  if p_language is not null and p_language not in ('java', 'csharp') then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
  update public.live_lesson_items
     set title = coalesce(left(btrim(p_title), 80), title), language = coalesce(p_language, language), updated_at = now()
   where id = i.id;
  perform private.live_meta(i.lesson_id);
  return jsonb_build_object('ok', true);
end;
$$;

-- the new order of all examples (every id of the lesson, once)
create or replace function public.live_reorder_items(p_lesson_id uuid, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons := private.live_lock(p_lesson_id);
begin
  if p_ids is null or cardinality(p_ids) <> (select count(*) from public.live_lesson_items where lesson_id = v.id)
     or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.live_lesson_items where id = x and lesson_id = v.id)) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  update public.live_lesson_items i set position = o.n - 1
    from unnest(p_ids) with ordinality o(id, n) where i.id = o.id;
  perform private.live_meta(v.id);
  return jsonb_build_object('ok', true);
end;
$$;

-- delete one example (never the last one); the active one moves to a neighbour
create or replace function public.live_delete_item(p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i public.live_lesson_items := private.live_lock_item(p_item_id);
  v public.live_lessons;
  v_next uuid;
begin
  select * into v from public.live_lessons where id = i.lesson_id;
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if (select count(*) from public.live_lesson_items where lesson_id = v.id) <= 1 then
    return jsonb_build_object('ok', false, 'reason', 'last_item');
  end if;
  delete from public.live_lesson_items where id = i.id;
  select id into v_next from public.live_lesson_items where lesson_id = v.id
   order by (position > i.position) desc, abs(position - i.position), position limit 1;
  update public.live_lessons
     set active_item_id = case when active_item_id = i.id then v_next else active_item_id end,
         public_active_item_id = case when public_active_item_id = i.id
           then (select id from public.live_lesson_items where lesson_id = v.id and is_public
                 order by (position > i.position) desc, abs(position - i.position), position limit 1)
           else public_active_item_id end
   where id = v.id;
  perform private.live_meta(v.id);
  return jsonb_build_object('ok', true, 'active_item_id', (select active_item_id from public.live_lessons where id = v.id));
end;
$$;

create or replace function public.live_set_active(p_lesson_id uuid, p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons := private.live_lock(p_lesson_id);
begin
  if not exists (select 1 from public.live_lesson_items where id = p_item_id and lesson_id = v.id) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  update public.live_lessons set active_item_id = p_item_id,
         public_active_item_id = case when v.status = 'live' then p_item_id else public_active_item_id end
   where id = v.id;
  if v.status = 'live' then perform private.live_meta(v.id); end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- the typed code (batched by the app, about twice a second while typing), the line the teacher is at and the
-- highlighted lines. Saved every time; sent to the class only while the lesson is live.
-- p_patch (optional) = the same change as one edit against the version the database has: {b: base rev, f: from, t: to,
-- i: inserted text} (offsets in characters). When it applies cleanly to the saved code and gives exactly p_code, the
-- class gets only the edit (a few bytes instead of the whole code); otherwise, or when the edit is not smaller, the
-- whole code is sent. A student who does not hold version b reads the state again.
create or replace function public.live_push(p_item_id uuid, p_code text, p_at_line integer default null, p_highlight integer[] default null,
                                            p_patch jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i public.live_lesson_items := private.live_lock_item(p_item_id);
  v public.live_lessons;
  v_hl integer[] := coalesce(p_highlight, i.highlight);
  v_old text := i.code;
  v_old_rev integer := i.rev;
  v_seq bigint;
  v_f integer; v_t integer; v_ins text;
  v_msg jsonb;
begin
  if p_code is null or length(p_code) > 60000 then return jsonb_build_object('ok', false, 'reason', 'too_long'); end if;
  if cardinality(v_hl) > 200 or exists (select 1 from unnest(v_hl) x where x is null or x not between 1 and 10000) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  select * into v from public.live_lessons where id = i.lesson_id;
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  update public.live_lesson_items
     set code = p_code, rev = rev + case when p_code is distinct from code then 1 else 0 end,
         at_line = p_at_line, highlight = v_hl, updated_at = now()
   where id = i.id returning * into i;
  if v.status = 'live' then
    update public.live_lesson_items
       set is_public = true, public_code = code, public_rev = rev, public_at_line = at_line, public_highlight = highlight
     where id = i.id;
    v_msg := jsonb_build_object('t', 'code', 'i', i.id, 'r', i.rev, 'at', i.at_line, 'hl', to_jsonb(i.highlight));
    begin
      v_f := (p_patch->>'f')::integer; v_t := (p_patch->>'t')::integer; v_ins := coalesce(p_patch->>'i', '');
    exception when others then v_f := null;
    end;
    if i.rev = v_old_rev then
      v_msg := v_msg || jsonb_build_object('d', jsonb_build_array(0, 0, ''), 'b', v_old_rev);       -- code unchanged: line/highlights only
    elsif p_patch is not null and (p_patch->>'b')::integer is not distinct from v_old_rev and v_f is not null and v_t is not null
       and v_f between 0 and length(v_old) and v_t between v_f and length(v_old)
       and length(v_ins) + 40 < length(p_code)
       and left(v_old, v_f) || v_ins || substr(v_old, v_t + 1) = p_code then
      v_msg := v_msg || jsonb_build_object('d', jsonb_build_array(v_f, v_t, v_ins), 'b', v_old_rev);
    else
      v_msg := v_msg || jsonb_build_object('c', i.code);
    end if;
    v_seq := private.live_emit(v.id, v_msg);
  end if;
  return jsonb_build_object('ok', true, 'rev', i.rev, 'seq', v_seq);
end;
$$;

-- the state of a run of this example (the app runs the code once, on the teacher's device, and sends the terminal):
-- {id, st: 'running'|'done', status, out, exc, rev (the code version that ran), ms, ...}, at most 40000 characters
create or replace function public.live_push_run(p_item_id uuid, p_run jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i public.live_lesson_items := private.live_lock_item(p_item_id);
  v public.live_lessons;
begin
  if p_run is not null and (jsonb_typeof(p_run) <> 'object' or length(p_run::text) > 40000) then
    return jsonb_build_object('ok', false, 'reason', 'too_long');
  end if;
  select * into v from public.live_lessons where id = i.lesson_id;
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  update public.live_lesson_items set last_run = p_run, updated_at = now() where id = i.id;
  if v.status = 'live' then
    update public.live_lesson_items set public_run = p_run where id = i.id;
    perform private.live_emit(v.id, jsonb_build_object('t', 'run', 'i', i.id, 'run', p_run));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- the example's starting point ("back to the start" returns to it); never shown to students
create or replace function public.live_set_base(p_item_id uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.live_lesson_items := private.live_lock_item(p_item_id);
begin
  if p_code is not null and length(p_code) > 60000 then return jsonb_build_object('ok', false, 'reason', 'too_long'); end if;
  update public.live_lesson_items set base_code = p_code, updated_at = now() where id = i.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- delete a lesson that never went live (a draft); a lesson that was taught stays in the class's history
create or replace function public.live_delete_draft(p_lesson_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons := private.live_lock(p_lesson_id);
begin
  if v.status <> 'draft' then return jsonb_build_object('ok', false, 'reason', 'not_draft'); end if;
  delete from public.live_lessons where id = v.id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function private.live_can_manage(uuid), private.live_can_view(uuid), private.live_lock(uuid),
  private.live_lock_item(uuid), private.live_emit(uuid, jsonb, boolean), private.live_meta(uuid, boolean),
  private.live_publish_all(uuid), private.live_item_json(public.live_lesson_items, boolean)
  from public, anon, authenticated;
revoke all on function private.live_topic_ok(text) from public, anon;
grant execute on function private.live_topic_ok(text) to authenticated;
revoke all on function public.live_state(uuid), public.live_list(uuid),
  public.live_create(uuid, text, text, text, text, uuid, text), public.live_set_status(uuid, text),
  public.live_set_title(uuid, text), public.live_add_item(uuid, text, text, text), public.live_duplicate_item(uuid, text),
  public.live_update_item(uuid, text, text), public.live_reorder_items(uuid, uuid[]), public.live_delete_item(uuid),
  public.live_set_active(uuid, uuid), public.live_push(uuid, text, integer, integer[], jsonb), public.live_push_run(uuid, jsonb),
  public.live_set_base(uuid, text), public.live_delete_draft(uuid)
  from public, anon;
grant execute on function public.live_state(uuid), public.live_list(uuid),
  public.live_create(uuid, text, text, text, text, uuid, text), public.live_set_status(uuid, text),
  public.live_set_title(uuid, text), public.live_add_item(uuid, text, text, text), public.live_duplicate_item(uuid, text),
  public.live_update_item(uuid, text, text), public.live_reorder_items(uuid, uuid[]), public.live_delete_item(uuid),
  public.live_set_active(uuid, uuid), public.live_push(uuid, text, integer, integer[], jsonb), public.live_push_run(uuid, jsonb),
  public.live_set_base(uuid, text), public.live_delete_draft(uuid)
  to authenticated;

-- ---------- 6. realtime: who may listen on 'l:<class>' (nobody may send there from a browser) ----------
create policy hevanti_live_listen on realtime.messages
  for select to authenticated
  using (extension = 'broadcast' and (select private.live_topic_ok((select realtime.topic()))));

insert into private.applied_migrations (version, name) values ('20261231000100', 'live_lessons');

commit;
