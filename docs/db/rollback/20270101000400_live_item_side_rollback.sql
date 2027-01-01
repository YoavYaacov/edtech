-- Rollback for 20270101000400_live_item_side (M33, every board or example keeps its own question).
-- Restores live_set_side exactly as M30 made it and live_set_active exactly as M28 made it, drops the helper, removes the
-- "q" key from examples' data (the lesson-level question stays as it is) and the ledger row.
begin;
-- the M30 version, unchanged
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

-- the M28 version, unchanged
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

drop function if exists private.live_side_of(uuid);
update public.live_lesson_items set data = data - 'q' where data ? 'q';
delete from private.applied_migrations where version = '20270101000400';
commit;
