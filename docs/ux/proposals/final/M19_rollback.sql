-- M19 rollback: removes images inside solutions and restores the four replaced functions to their live bodies of 29.12.2026
-- (read from the live database before the run; identical copies in /mnt/project-files/backups/solution-images-2026-12-29/).
-- Data loss on rollback: only solution-image rows (and their snapshot rows). Image FILES stay in the bucket.
begin;
drop policy if exists "question-images: student reads revealed solution" on storage.objects;
drop trigger if exists assignment_questions_snapshot_part_solution_images on public.assignment_questions;
drop function if exists public.add_solution_image(uuid, uuid, text, text, integer, integer, smallint);
drop function if exists public.update_solution_image(uuid, text);
drop function if exists public.remove_solution_image(uuid);
drop function if exists private.snapshot_part_solution_images();

CREATE OR REPLACE FUNCTION private.snapshot_question_images()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
begin
  if new.snapshot_at is not null and new.snapshot_at is distinct from old.snapshot_at then
    delete from public.assignment_question_images where assignment_question_id = new.id;
    insert into public.assignment_question_images (assignment_question_id, position, path, mime_type, width, height, alt_text)
    select new.id, (row_number() over (order by i.position) - 1)::smallint, i.path, i.mime_type, i.width, i.height, i.alt_text
    from public.question_images i where i.question_id = new.question_id;
  elsif new.snapshot_at is null and old.snapshot_at is not null then
    delete from public.assignment_question_images where assignment_question_id = new.id;
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.question_image_deletable(p_name text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select (storage.foldername(p_name))[1] = (select auth.uid())::text
     and not exists (select 1 from public.question_images where path = p_name)
     and not exists (select 1 from public.question_part_images where path = p_name)
     and not exists (select 1 from public.assignment_question_images where path = p_name);
$function$;

CREATE OR REPLACE FUNCTION private.import_item_result(p_question_id uuid, p_existing boolean)
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'ok', true, 'question_id', p_question_id, 'existing', p_existing,
    'part_ids', coalesce((select jsonb_agg(qp.id order by qp.position) from public.question_parts qp where qp.question_id = p_question_id), '[]'::jsonb),
    'images', (select count(*) from public.question_images i where i.question_id = p_question_id),
    'part_images', coalesce((select jsonb_agg((select count(*) from public.question_part_images pi where pi.part_id = qp.id) order by qp.position)
                             from public.question_parts qp where qp.question_id = p_question_id), '[]'::jsonb));
$function$;

CREATE OR REPLACE FUNCTION public.save_question_parts(p_question_id uuid, p_parts jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_el jsonb; v_i int := 0; v_id uuid; v_ids uuid[] := '{}'; v_hint jsonb; v_levels smallint[];
  v_removed jsonb;
begin
  if not exists (select 1 from public.questions where id = p_question_id and owner_id = v_uid) then
    raise exception 'Question not found' using errcode = 'P0002';
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' then return jsonb_build_object('ok', false, 'reason', 'bad_input'); end if;
  if jsonb_array_length(p_parts) > 26 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
  perform 1 from public.questions where id = p_question_id for update;

  if exists (select 1 from jsonb_array_elements(p_parts) e
             where nullif(e ->> 'id', '') is not null
               and not exists (select 1 from public.question_parts qp where qp.id = (e ->> 'id')::uuid and qp.question_id = p_question_id)) then
    return jsonb_build_object('ok', false, 'reason', 'bad_part');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('path', i.path)), '[]'::jsonb) into v_removed
  from public.question_part_images i join public.question_parts qp on qp.id = i.part_id
  where qp.question_id = p_question_id
    and qp.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_parts) e where nullif(e ->> 'id', '') is not null);
  delete from public.question_parts qp where qp.question_id = p_question_id
    and qp.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_parts) e where nullif(e ->> 'id', '') is not null);

  for v_el in select * from jsonb_array_elements(p_parts) loop
    v_id := nullif(v_el ->> 'id', '')::uuid;
    if v_id is null then
      insert into public.question_parts (question_id, position, label, body_md, points)
      values (p_question_id, v_i, left(btrim(coalesce(v_el ->> 'label', '')), 20), coalesce(v_el ->> 'body_md', ''),
              nullif(v_el ->> 'points', '')::numeric)
      returning id into v_id;
    else
      update public.question_parts set position = v_i, label = left(btrim(coalesce(v_el ->> 'label', '')), 20),
        body_md = coalesce(v_el ->> 'body_md', ''), points = nullif(v_el ->> 'points', '')::numeric
      where id = v_id;
    end if;
    v_ids := v_ids || v_id;

    v_levels := '{}';
    for v_hint in select * from jsonb_array_elements(coalesce(v_el -> 'hints', '[]'::jsonb)) loop
      if btrim(coalesce(v_hint ->> 'content_md', '')) <> '' then
        insert into public.question_part_hints (part_id, level, content_md)
        values (v_id, (v_hint ->> 'level')::smallint, v_hint ->> 'content_md')
        on conflict (part_id, level) do update set content_md = excluded.content_md;
        v_levels := v_levels || (v_hint ->> 'level')::smallint;
      end if;
    end loop;
    delete from public.question_part_hints where part_id = v_id and not (level = any (v_levels));

    insert into public.question_part_solutions (part_id, solution_code, explanation_md, final_answer_md)
    values (v_id, coalesce(v_el -> 'solution' ->> 'solution_code', ''), coalesce(v_el -> 'solution' ->> 'explanation_md', ''),
            coalesce(v_el -> 'solution' ->> 'final_answer_md', ''))
    on conflict (part_id) do update set solution_code = excluded.solution_code,
      explanation_md = excluded.explanation_md, final_answer_md = excluded.final_answer_md;
    v_i := v_i + 1;
  end loop;

  update public.questions set updated_at = now() where id = p_question_id;
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids),
    'removed_images', (select coalesce(jsonb_agg(jsonb_build_object('path', x ->> 'path',
        'deletable', not exists (select 1 from public.assignment_question_images a where a.path = x ->> 'path')
                     and not exists (select 1 from public.question_images b where b.path = x ->> 'path'))), '[]'::jsonb)
      from jsonb_array_elements(v_removed) x));
end;
$function$;

drop function if exists private.sees_solution_image(text);
drop table if exists public.assignment_question_solution_images;
drop table if exists public.question_part_solution_images;
drop table if exists public.question_solution_images;
delete from private.applied_migrations where version = '20261229000100';
commit;
