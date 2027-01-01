-- Rollback for 20270101000300_live_control (M32, a student writes the code from their own screen).
-- Drops the new functions, trigger and columns (who writes now and the raised hands are lost: harmless, they only
-- live during a lesson), restores live_push and live_push_run exactly as M28 made them and live_state exactly as M30
-- made it, and removes the ledger row.
begin;
drop trigger if exists live_lessons_control_reset on public.live_lessons;
drop function if exists public.live_hand(uuid, boolean, uuid), public.live_control(uuid, uuid), public.live_release(uuid),
  private.live_control_reset(), private.live_is_student(uuid, uuid), private.live_name(uuid);

-- the M28 versions, unchanged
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

drop function if exists private.live_write_item(uuid);

-- the M30 version, unchanged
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

alter table public.live_lessons drop column if exists control_user, drop column if exists control_since, drop column if exists hands;
delete from private.applied_migrations where version = '20270101000300';
commit;
