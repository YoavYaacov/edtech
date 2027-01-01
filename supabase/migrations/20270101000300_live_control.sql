-- =====================================================================
-- Migration: 20270101000300_live_control   (M32, "שיעור חי": a student writes the code from their own screen)
-- Asked for: Yoav 1.1.2027 11:25 UTC: "שתלמיד יכול לבקש ... לערוך את הקוד ... או להריץ ... מתוך המסך שלו הוא שולט
--   בקוד. אפשרות שנייה זה שאני יוזם את זה ... בקבוצה צריך לתת לי רשימה של תלמידים, ואני בוחר את מי".
--   Migrations approved in advance by him (15.12.2026), each with a backup, a rollback and a check.
--
-- What it adds:
--   * live_lessons.control_user / control_since: the ONE student who writes now (null = the teacher writes, as before).
--     live_lessons.hands: the students who asked to write, in order: [{u, at}].
--     A trigger clears all three whenever the lesson stops being live (paused, ended), so control never outlives the
--     broadcast. Existing rows: control null, hands '[]' (nothing else changes).
--   * public.live_hand(lesson, up, student default null): a student of the class raises or lowers their own hand while
--     the lesson is live; the teacher may lower anyone's hand. Message {t:'hand'} (students' apps ignore it; the
--     teacher's app reads the state again).
--   * public.live_control(lesson, student): the class's teacher gives the writing to one student of the class (their
--     hand goes down), or takes it back (null). Message {t:'ctl'} (everyone reads the state again; no name or id in it).
--   * public.live_release(lesson): the student who writes gives it back.
--   * live_push / live_push_run (replaced, same signatures): the student who holds control may write and send the
--     terminal of the lesson's ACTIVE example while it is live; nothing else. While a student holds control nobody
--     else (the teacher included) writes that example; the teacher's other examples are untouched. Everything else in
--     both functions is as in M28.
--   * live_state (replaced, same signature): as in M30, plus 'control'. The teacher gets {u, name, since}, the raised
--     hands with names and the class's students (roster, for choosing who writes). A student gets only
--     {me: holds it, other: someone else does, hand: their own hand is up} (no classmates' names or ids).
--   * The board: not in this step. Control is kept per lesson, so the board can get the same check later.
--
-- Risk tier: R1. Three new columns on live_lessons (with defaults), one trigger, three new functions, three replaced
--   live_* functions (same signatures, same behaviour for the teacher when no student holds control). No row of any
--   existing table changes apart from the new columns' defaults. Nothing in TeacherApp is touched.
-- Prerequisite: 20261231000300 (M30).
-- Rollback: docs/db/rollback/20270101000300_live_control_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261231000300') then
    raise exception 'Run 20261231000300_live_boards.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20270101000300') then
    raise exception '20270101000300 already applied.';
  end if;
end $$;

-- ---------- 1. columns + reset when the lesson stops being live ----------
alter table public.live_lessons
  add column control_user  uuid,
  add column control_since timestamptz,
  add column hands         jsonb not null default '[]'::jsonb check (jsonb_typeof(hands) = 'array');

create or replace function private.live_control_reset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status <> 'live' then
    new.control_user := null; new.control_since := null; new.hands := '[]'::jsonb;
  end if;
  return new;
end;
$$;
create trigger live_lessons_control_reset before update of status on public.live_lessons
  for each row execute function private.live_control_reset();

-- a student of the class (a member, or the private student of a personal class)
create or replace function private.live_is_student(p_class_id uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (
    select 1 from public.classes c
    where c.id = p_class_id
      and (c.personal_student_id = p_user
           or exists (select 1 from public.class_students cs where cs.class_id = c.id and cs.student_id = p_user)))
$$;

create or replace function private.live_name(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(trim(p.full_name), ''), nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), '')
  from public.profiles p where p.id = p_user
$$;

-- ---------- 2. hands, giving and giving back ----------
create or replace function public.live_hand(p_lesson_id uuid, p_up boolean, p_student uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.live_lessons;
  v_uid uuid := (select auth.uid());
  v_target uuid;
  v_had boolean;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v from public.live_lessons where id = p_lesson_id for update;
  if v.id is null or not private.live_can_view(v.class_id) then raise exception 'Live lesson not found' using errcode = 'P0002'; end if;
  if private.live_can_manage(v.class_id) then
    if coalesce(p_up, false) or p_student is null then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
    v_target := p_student;
  else
    if v.status = 'draft' then raise exception 'Live lesson not found' using errcode = 'P0002'; end if;
    v_target := v_uid;
  end if;
  if v.status <> 'live' then return jsonb_build_object('ok', false, 'reason', 'not_live'); end if;
  v_had := exists (select 1 from jsonb_array_elements(v.hands) h where h->>'u' = v_target::text);
  if coalesce(p_up, false) then
    if v_had or v.control_user = v_target then return jsonb_build_object('ok', true); end if;
    if jsonb_array_length(v.hands) >= 200 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
    update public.live_lessons set hands = hands || jsonb_build_array(jsonb_build_object('u', v_target, 'at', now())) where id = v.id;
  else
    if not v_had then return jsonb_build_object('ok', true); end if;
    update public.live_lessons
       set hands = coalesce((select jsonb_agg(h order by ord) from jsonb_array_elements(v.hands) with ordinality t(h, ord)
                             where h->>'u' <> v_target::text), '[]'::jsonb)
     where id = v.id;
  end if;
  perform private.live_emit(v.id, jsonb_build_object('t', 'hand'));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.live_control(p_lesson_id uuid, p_student uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.live_lessons := private.live_lock(p_lesson_id);
begin
  if v.status <> 'live' then return jsonb_build_object('ok', false, 'reason', 'not_live'); end if;
  if p_student is not null and not private.live_is_student(v.class_id, p_student) then
    return jsonb_build_object('ok', false, 'reason', 'not_student');
  end if;
  if v.control_user is not distinct from p_student then return jsonb_build_object('ok', true); end if;
  update public.live_lessons
     set control_user = p_student,
         control_since = case when p_student is null then null else now() end,
         hands = case when p_student is null then hands
                      else coalesce((select jsonb_agg(h order by ord) from jsonb_array_elements(v.hands) with ordinality t(h, ord)
                                     where h->>'u' <> p_student::text), '[]'::jsonb) end
   where id = v.id;
  perform private.live_emit(v.id, jsonb_build_object('t', 'ctl'));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.live_release(p_lesson_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.live_lessons;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v from public.live_lessons where id = p_lesson_id for update;
  if v.id is null or not private.live_can_view(v.class_id) then raise exception 'Live lesson not found' using errcode = 'P0002'; end if;
  if v.control_user is distinct from v_uid then return jsonb_build_object('ok', true); end if;
  update public.live_lessons set control_user = null, control_since = null where id = v.id;
  perform private.live_emit(v.id, jsonb_build_object('t', 'ctl'));
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- 3. who may write an example now ----------
-- The example, locked, with its lesson, when the caller may write it now:
--   the class's teacher: any example, except the active one while a student holds control ('student_writes');
--   the student who holds control: only the active example, only while the lesson is live ('not_holder' otherwise).
-- Anyone else gets "not found", as in M28.
create or replace function private.live_write_item(p_item_id uuid, out item public.live_lesson_items, out reason text)
language plpgsql security definer set search_path = '' as $$
declare
  v_lesson uuid;
  v public.live_lessons;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select lesson_id into v_lesson from public.live_lesson_items where id = p_item_id;
  if v_lesson is null then raise exception 'Live lesson not found' using errcode = 'P0002'; end if;
  select * into v from public.live_lessons where id = v_lesson for update;
  if private.live_can_manage(v.class_id) then
    if v.control_user is not null and v.status = 'live' and v.active_item_id = p_item_id then reason := 'student_writes'; end if;
  elsif v.control_user is not null and v.control_user = v_uid then
    if v.status <> 'live' or v.public_active_item_id is distinct from p_item_id then reason := 'not_holder'; end if;
  else
    raise exception 'Live lesson not found' using errcode = 'P0002';
  end if;
  select * into item from public.live_lesson_items where id = p_item_id for update;
end;
$$;

-- live_push: M28's body; only the first lines (who may write) changed
create or replace function public.live_push(p_item_id uuid, p_code text, p_at_line integer default null, p_highlight integer[] default null,
                                            p_patch jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  w record := private.live_write_item(p_item_id);
  i public.live_lesson_items := w.item;
  v public.live_lessons;
  v_hl integer[] := coalesce(p_highlight, i.highlight);
  v_old text := i.code;
  v_old_rev integer := i.rev;
  v_seq bigint;
  v_f integer; v_t integer; v_ins text;
  v_msg jsonb;
begin
  if w.reason is not null then return jsonb_build_object('ok', false, 'reason', w.reason); end if;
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

-- live_push_run: M28's body; only who may write changed (the student who writes runs the code on their own device)
create or replace function public.live_push_run(p_item_id uuid, p_run jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  w record := private.live_write_item(p_item_id);
  i public.live_lesson_items := w.item;
  v public.live_lessons;
begin
  if w.reason is not null then return jsonb_build_object('ok', false, 'reason', w.reason); end if;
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

-- ---------- 4. reading: M30's live_state plus 'control' ----------
create or replace function public.live_state(p_lesson_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v public.live_lessons;
  v_manage boolean;
  v_uid uuid := (select auth.uid());
  v_control jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v from public.live_lessons where id = p_lesson_id;
  if v.id is null or not private.live_can_view(v.class_id) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  v_manage := private.live_can_manage(v.class_id);
  if not v_manage and v.status = 'draft' then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_manage then
    v_control := jsonb_build_object(
      'u', v.control_user, 'name', case when v.control_user is not null then private.live_name(v.control_user) end, 'since', v.control_since,
      'hands', coalesce((select jsonb_agg(jsonb_build_object('u', h->>'u', 'at', h->'at', 'name', private.live_name((h->>'u')::uuid)) order by ord)
        from jsonb_array_elements(v.hands) with ordinality t(h, ord)), '[]'::jsonb),
      'roster', coalesce((select jsonb_agg(jsonb_build_object('u', x.id, 'name', private.live_name(x.id)) order by private.live_name(x.id))
        from (select cs.student_id as id from public.class_students cs where cs.class_id = v.class_id
              union select c.personal_student_id from public.classes c where c.id = v.class_id and c.personal_student_id is not null) x), '[]'::jsonb));
  else
    v_control := jsonb_build_object('me', v.control_user is not null and v.control_user = v_uid,
      'other', v.control_user is not null and v.control_user <> v_uid,
      'hand', exists (select 1 from jsonb_array_elements(v.hands) h where h->>'u' = v_uid::text));
  end if;
  return jsonb_build_object(
    'ok', true, 'can_manage', v_manage,
    'lesson', jsonb_build_object('id', v.id, 'class_id', v.class_id, 'title', v.title, 'mode', v.mode, 'status', v.status, 'seq', v.seq,
      'active_item_id', case when v_manage then v.active_item_id else v.public_active_item_id end,
      'started_at', v.started_at, 'ended_at', v.ended_at, 'created_at', v.created_at,
      'class_title', (select title from public.classes where id = v.class_id),
      'members', case when v_manage then (select count(*) from public.class_students where class_id = v.class_id) end,
      'course_id', (select course_id from public.classes where id = v.class_id),
      'side', case when v_manage then v.side else v.public_side end,
      'control', v_control),
    'items', coalesce((select jsonb_agg(private.live_item_json(i, v_manage) order by i.position, i.created_at)
      from public.live_lesson_items i where i.lesson_id = v.id and (v_manage or i.is_public)), '[]'::jsonb));
end;
$$;

-- ---------- 5. grants ----------
revoke all on function private.live_control_reset(), private.live_is_student(uuid, uuid), private.live_name(uuid),
  private.live_write_item(uuid) from public, anon, authenticated;
revoke all on function public.live_hand(uuid, boolean, uuid), public.live_control(uuid, uuid), public.live_release(uuid)
  from public, anon;
grant execute on function public.live_hand(uuid, boolean, uuid), public.live_control(uuid, uuid), public.live_release(uuid)
  to authenticated;
-- replaced functions keep their grants (create or replace); stated again for clarity
revoke all on function public.live_push(uuid, text, integer, integer[], jsonb), public.live_push_run(uuid, jsonb), public.live_state(uuid)
  from public, anon;
grant execute on function public.live_push(uuid, text, integer, integer[], jsonb), public.live_push_run(uuid, jsonb), public.live_state(uuid)
  to authenticated;

insert into private.applied_migrations (version, name) values ('20270101000300', 'live_control');

commit;
