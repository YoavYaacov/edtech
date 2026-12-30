-- Rollback for 20261230000700_lesson_numbers (M27). Restores import_lesson_version to its body before M27
-- (as live on 30.12.2026), drops set_lesson_number, the helper, the check and the column (the numbers are lost;
-- a copy of the numbers is in the M27 backup folder), and removes the ledger row.
begin;
create or replace function public.import_lesson_version(p_lesson_key text, p_title text, p_course_id uuid, p_meta jsonb, p_hash text, p_html text, p_topic_ids uuid[] default '{}'::uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_uid     uuid := (select auth.uid());
  v_lesson  public.lessons%rowtype;
  v_created boolean := false;
  v_no      integer;
  v_ver     uuid;
  v_dup     record;
  v_title   text := left(btrim(coalesce(p_title, '')), 200);
  v_key     text := btrim(coalesce(p_lesson_key, ''));
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if char_length(v_key) not between 3 and 80 or char_length(v_title) < 1
     or p_hash !~ '^[0-9a-f]{64}$' or p_html is null or octet_length(p_html) not between 1 and 6291456
     or left(p_html, 15) <> '<!DOCTYPE html>' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;

  select * into v_lesson from public.lessons where owner_id = v_uid and lesson_key = v_key for update;

  if v_lesson.id is null then
    if p_course_id is null or not private.owns_course(p_course_id) then
      raise exception 'Course not found' using errcode = 'P0002';
    end if;
    if exists (select 1 from unnest(coalesce(p_topic_ids, '{}')) x
               where not exists (select 1 from public.topics t
                                 where t.id = x and t.course_id = p_course_id and not t.is_archived)) then
      return jsonb_build_object('ok', false, 'reason', 'bad_topics');
    end if;
    insert into public.lessons (owner_id, course_id, lesson_key, title) values (v_uid, p_course_id, v_key, v_title)
    on conflict (owner_id, lesson_key) do nothing;
    select * into v_lesson from public.lessons where owner_id = v_uid and lesson_key = v_key for update;
    v_created := true;
    insert into public.lesson_topics (lesson_id, topic_id)
      select v_lesson.id, x from unnest(coalesce(p_topic_ids, '{}')) x on conflict do nothing;
  elsif p_course_id is not null and p_course_id <> v_lesson.course_id then
    return jsonb_build_object('ok', false, 'reason', 'course_mismatch');
  end if;
  -- existing lesson: topic links are kept exactly as they are (changed only via set_lesson_topics)

  select id, version_no into v_dup from public.lesson_versions
   where lesson_id = v_lesson.id and content_hash = p_hash and origin = 'upload' limit 1;
  if v_dup.id is not null then
    return jsonb_build_object('ok', true, 'duplicate', true, 'lesson_id', v_lesson.id,
                              'version_id', v_dup.id, 'version_no', v_dup.version_no, 'created_lesson', false);
  end if;

  select coalesce(max(version_no), 0) + 1 into v_no from public.lesson_versions where lesson_id = v_lesson.id;
  insert into public.lesson_versions (lesson_id, version_no, content_hash, title, meta, size_bytes, origin)
  values (v_lesson.id, v_no, p_hash, v_title, coalesce(p_meta, '{}'::jsonb), octet_length(p_html), 'upload')
  returning id into v_ver;
  insert into public.lesson_bundles (version_id, html) values (v_ver, p_html);

  return jsonb_build_object('ok', true, 'duplicate', false, 'lesson_id', v_lesson.id,
                            'version_id', v_ver, 'version_no', v_no, 'created_lesson', v_created);
end $function$;

drop function if exists public.set_lesson_number(uuid, text);
drop function if exists private.lesson_number_or_null(text);
alter table public.lessons drop constraint if exists lessons_lesson_number_format;
alter table public.lessons drop column if exists lesson_number;
delete from private.applied_migrations where version = '20261230000700';
commit;
