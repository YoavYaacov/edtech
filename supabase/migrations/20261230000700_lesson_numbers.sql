-- =====================================================================
-- Migration: 20261230000700_lesson_numbers   (M27, a number for every lesson: 1.1, 1.2 ... 1.10)
-- Asked for: Yoav 30.12.2026:
--   "כל השיעורונים צריכים להיות ממוספרים: 1.1, 1.2, 1.3 וכן הלאה כפי ששם הקובץ שלהם מתאם אותם. זה פשוט לפי התכנון שלי."
--   and his numbered plan (CS fundamentals chapters 1-9, math 572 complex numbers units 1-4), same day 20:48 UTC.
--
--   * public.lessons.lesson_number (text, NULL = no number). Format: 1 to 4 whole numbers joined by dots ("1.10").
--     Sorting is done by the app part by part, so 1.10 comes after 1.9.
--   * private.lesson_number_or_null(text): a trimmed, valid number without leading zeros ("01.02" -> "1.2"), else NULL.
--   * public.set_lesson_number(lesson, number): owner teacher; empty = remove the number; invalid -> bad_number.
--   * public.import_lesson_version: same body as live, plus: when the upload's manifest carries lessonNumber
--     (the app fills it from the manifest, the file name or the title), the lesson takes that number.
--     A manifest without a number leaves the lesson's number as it is.
--   * Backfill: 42 of the 44 lessons get the number from Yoav's plan, matched by course + lesson_key (titles unchanged).
--     Left without a number (not in the plan): analytic-geometry-circle-lab (572), recursion-call-stack (data structures).
--
-- Risk tier: R1. One nullable column + check, two new functions, one function replaced (same signature, live body plus
--   one block). Rows changed: lessons.lesson_number (and updated_at by its trigger) on the 42 mapped lessons only.
--   No policy or grant change on tables (lessons already has table-level SELECT for authenticated).
-- Prerequisite: 20261230000500 (M25). (20261230000600 is M26, chat mute; not required.)
-- Rollback: docs/db/rollback/20261230000700_lesson_numbers_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261230000500') then
    raise exception 'Run 20261230000500_resubmit_for_student.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261230000700') then
    raise exception '20261230000700 already applied.';
  end if;
end $$;

-- 1. the column
alter table public.lessons add column lesson_number text;
alter table public.lessons add constraint lessons_lesson_number_format
  check (lesson_number is null or lesson_number ~ '^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$');

-- 2. normalising helper
create or replace function private.lesson_number_or_null(p text)
returns text language sql immutable set search_path = '' as $$
  select case when btrim(coalesce(p, '')) ~ '^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$'
              then regexp_replace(btrim(p), '(^|\.)0+([0-9])', '\1\2', 'g') end
$$;
revoke all on function private.lesson_number_or_null(text) from public, anon, authenticated;

-- 3. the teacher sets / removes a lesson's number
create or replace function public.set_lesson_number(p_lesson_id uuid, p_number text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.lessons%rowtype; v_num text;
begin
  select * into l from public.lessons where id = p_lesson_id for update;
  if l.id is null or not private.owns_lesson(l.id) then raise exception 'Lesson not found' using errcode = 'P0002'; end if;
  if btrim(coalesce(p_number, '')) = '' then
    v_num := null;
  else
    v_num := private.lesson_number_or_null(p_number);
    if v_num is null then return jsonb_build_object('ok', false, 'reason', 'bad_number'); end if;
  end if;
  if l.lesson_number is distinct from v_num then
    update public.lessons set lesson_number = v_num where id = l.id;
  end if;
  return jsonb_build_object('ok', true, 'lesson_number', v_num);
end $$;
revoke all on function public.set_lesson_number(uuid, text) from public, anon;
grant execute on function public.set_lesson_number(uuid, text) to authenticated;

-- 4. upload: the live body (30.12.2026) plus the "lesson number" block before the duplicate check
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
  v_num     text := private.lesson_number_or_null(p_meta->>'lessonNumber');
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

  -- M27: the upload's number (manifest lessonNumber) becomes the lesson's number; no number = keep the current one
  if v_num is not null and v_lesson.lesson_number is distinct from v_num then
    update public.lessons set lesson_number = v_num where id = v_lesson.id;
  end if;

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

-- 5. backfill from Yoav's plan (30.12.2026), by course + lesson_key. Only existing rows with no number are touched.
do $$
declare v_n integer;
begin
  with plan(course_id, lesson_key, num) as (values
    ('33b11d30-4864-4023-b979-f738d0fe0730'::uuid, 'cs-fundamentals-algorithms', '1.1'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-first-program', '1.2'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-output', '1.3'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-variables', '1.4'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-data-types', '1.5'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-assignment', '1.6'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-input', '1.7'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-arithmetic', '1.8'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-integer-division', '1.9'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-logical-expressions', '1.10'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-math', '1.11'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-if', '2.1'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-if-else', '2.2'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-else-if', '2.3'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-combined-conditions', '2.4'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-nested-conditions', '2.5'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-independent-conditions', '2.6'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-word-problem-to-code', '2.7'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-why-loops', '3.1'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-for-loop', '3.2'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-for-control', '3.3'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-while-loop', '3.4'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-loop-stop', '3.5'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-counters', '3.6'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-accumulators', '3.7'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-min-max', '3.8'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-digits', '3.9'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-nested-loops', '3.10'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-fundamentals-loop-tracing', '3.11'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-ch4-01-why-methods', '4.1'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-ch4-02-define-and-call', '4.2'),
    ('33b11d30-4864-4023-b979-f738d0fe0730', 'cs-ch4-03-parameters', '4.3'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-01-introduction', '1.1'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-02-powers-of-i', '1.2'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-03-arithmetic', '1.3'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-04-conjugate-division', '1.4'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-05-modulus', '1.5'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-06-square-roots', '1.6'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-07-quadratic-equations', '1.7'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-gauss-plane', '2.1'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-polar-form', '2.2'),
    ('633f9bcf-03fe-4b76-8a6c-ab700035d56e', 'math572-complex-polar-conversion', '2.3')
  )
  update public.lessons l set lesson_number = p.num
    from plan p where l.course_id = p.course_id and l.lesson_key = p.lesson_key and l.lesson_number is null;
  get diagnostics v_n = row_count;
  raise notice 'lesson numbers set: %', v_n;   -- 42 on the live database (30.12.2026); 0 on a replica without these rows
end $$;

insert into private.applied_migrations (version, name) values ('20261230000700', 'lesson_numbers');

commit;
