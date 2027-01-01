-- =====================================================================
-- Migration: 20270101000400_live_item_side   (M33, "שיעור חי": every board or example keeps its own question)
-- Asked for: Yoav 1.1.2027 11:49 UTC: "אני רוצה שכל לוח יחזיק תרגיל או שאלה אחרת. לא משהו אחיד".
--   Migrations approved in advance by him (15.12.2026), each with a backup, a rollback and a check; this one waits for
--   his word like the others.
--
-- What it changes (no new column, no new table):
--   * The question shown beside the board / the code (M30's live_lessons.side / public_side) now belongs to the example
--     the teacher is on. Which question each example holds is kept in that example's existing `data` jsonb as
--     {"q": <question id>} (only the id; the text is copied from the bank when it is shown, as in M30).
--   * private.live_side_of(question): M30's copy of a question (title, text, parts, image paths; never a solution, hint,
--     final answer, note or starter code), for a question the caller owns (question owner or course owner). Null otherwise.
--   * public.live_set_side (replaced, same signature): as in M30, and also records the question on the lesson's active
--     example (null removes it).
--   * public.live_set_active (replaced, same signature): as in M28, and the panel follows the new active example: its
--     question is copied again (or none: no panel). While paused only the teacher's copy changes; resume publishes it
--     (M30's live_publish_all already copies side to public_side).
--   * Backfill: a lesson that shows a question now records it on its active example (data gets a "q" key), so nothing
--     shown today disappears.
--
-- Risk tier: R1. Two replaced functions (same signatures), one new private helper, a "q" key added to `data` of at most
--   one example per lesson that shows a question. No other row changes. Nothing in TeacherApp is touched.
-- Prerequisite: 20270101000300 (M32).
-- Rollback: docs/db/rollback/20270101000400_live_item_side_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20270101000300') then
    raise exception 'Run 20270101000300_live_control.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20270101000400') then
    raise exception '20270101000400 already applied.';
  end if;
end $$;

-- ---------- 1. the copy of a question (M30's, moved into a helper) ----------
create or replace function private.live_side_of(p_question_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  q public.questions;
  v_side jsonb;
begin
  if p_question_id is null or v_uid is null then return null; end if;
  select qq.* into q from public.questions qq left join public.courses co on co.id = qq.course_id
   where qq.id = p_question_id and (qq.owner_id = v_uid or co.owner_id = v_uid);
  if q.id is null then return null; end if;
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
  return v_side;
end;
$$;

-- ---------- 2. choosing the question: for the active example ----------
create or replace function public.live_set_side(p_lesson_id uuid, p_question_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.live_lessons := private.live_lock(p_lesson_id);
  v_side jsonb;
begin
  if v.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if p_question_id is not null then
    v_side := private.live_side_of(p_question_id);
    if v_side is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if length(v_side::text) > 200000 then return jsonb_build_object('ok', false, 'reason', 'too_long'); end if;
  end if;
  update public.live_lessons set side = v_side, updated_at = now(),
         public_side = case when v.status = 'live' then v_side else public_side end
   where id = v.id;
  if v.active_item_id is not null then
    update public.live_lesson_items
       set data = case when p_question_id is null then data - 'q' else data || jsonb_build_object('q', p_question_id) end
     where id = v.active_item_id;
  end if;
  if v.status = 'live' then perform private.live_meta(v.id); end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- 3. switching example: the panel follows ----------
create or replace function public.live_set_active(p_lesson_id uuid, p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.live_lessons := private.live_lock(p_lesson_id);
  v_q text;
  v_side jsonb;
begin
  select data->>'q' into v_q from public.live_lesson_items where id = p_item_id and lesson_id = v.id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
  if v_q ~ '^[0-9a-fA-F-]{36}$' then v_side := private.live_side_of(v_q::uuid); end if;   -- gone or not the teacher's: no panel
  if v_side is not null and length(v_side::text) > 200000 then v_side := null; end if;
  update public.live_lessons
     set active_item_id = p_item_id,
         public_active_item_id = case when v.status = 'live' then p_item_id else public_active_item_id end,
         side = v_side,
         public_side = case when v.status = 'live' then v_side else public_side end
   where id = v.id;
  if v.status = 'live' then perform private.live_meta(v.id); end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- 4. backfill: what is shown today stays with its example ----------
update public.live_lesson_items i
   set data = i.data || jsonb_build_object('q', l.side->>'q')
  from public.live_lessons l
 where l.active_item_id = i.id and l.side ? 'q' and not (i.data ? 'q');

revoke all on function private.live_side_of(uuid) from public, anon, authenticated;
revoke all on function public.live_set_side(uuid, uuid), public.live_set_active(uuid, uuid) from public, anon;
grant execute on function public.live_set_side(uuid, uuid), public.live_set_active(uuid, uuid) to authenticated;

insert into private.applied_migrations (version, name) values ('20270101000400', 'live_item_side');

commit;
