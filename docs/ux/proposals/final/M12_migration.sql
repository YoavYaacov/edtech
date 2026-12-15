-- M12 (D23): personal class per private student. Version 20261215000200, name personal_class.
-- A personal class is a class of ONE student (kind = 'personal'). It is never listed as a class, has no join link,
-- is never linked to TeacherApp, and is created only when the teacher opens a private student's page in a course
-- (ensure_personal_class). Existing data is not changed: no class becomes personal, no student is moved.
begin;

do $guard$ begin
  if exists (select 1 from private.applied_migrations where version = '20261215000200') then
    raise exception 'M12 already applied';
  end if;
  if not exists (select 1 from private.applied_migrations where version = '20261215000100') then
    raise exception 'M12 needs M8 (20261215000100) first';
  end if;
end $guard$;

-- 1. kind + whose personal class it is (no FK on purpose: deleting a student must never be blocked by it)
alter table public.classes
  add column kind text not null default 'class',
  add column personal_student_id uuid;
alter table public.classes
  add constraint classes_kind_check check (kind in ('class', 'personal')),
  add constraint classes_personal_student_check check ((kind = 'personal') = (personal_student_id is not null));
create unique index classes_one_personal_per_student on public.classes (course_id, personal_student_id) where kind = 'personal';

-- 2. open (or reopen) the personal class of a private student in a course
create or replace function public.ensure_personal_class(p_course_id uuid, p_student_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_uid uuid := (select auth.uid()); v_class uuid; v_kind text; v_name text;
begin
  if v_uid is null or not private.is_teacher() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.courses c where c.id = p_course_id and c.owner_id = v_uid and not c.is_archived) then
    raise exception 'Course not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.teacher_students t where t.teacher_id = v_uid and t.student_id = p_student_id and t.status = 'active') then
    return jsonb_build_object('ok', false, 'reason', 'not_my_student');
  end if;
  if not exists (select 1 from public.course_enrollments e where e.course_id = p_course_id and e.student_id = p_student_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_enrolled');
  end if;
  perform pg_advisory_xact_lock(hashtext('personal_class:' || p_course_id::text || ':' || p_student_id::text));

  select cs.class_id, k.kind into v_class, v_kind
    from public.class_students cs join public.classes k on k.id = cs.class_id
   where cs.course_id = p_course_id and cs.student_id = p_student_id;
  if v_class is not null and v_kind <> 'personal' then
    return jsonb_build_object('ok', false, 'reason', 'in_class', 'class_id', v_class);   -- a class student is not private in this course
  end if;

  if v_class is null then
    -- the same personal class comes back if the student was moved to a class and back
    select k.id into v_class from public.classes k
     where k.course_id = p_course_id and k.kind = 'personal' and k.personal_student_id = p_student_id;
    if v_class is null then
      select left(coalesce(nullif(btrim(p.full_name), ''), 'תלמיד פרטי'), 120) into v_name from public.profiles p where p.id = p_student_id;
      insert into public.classes (owner_id, course_id, title, kind, personal_student_id, join_requires_approval)
      values (v_uid, p_course_id, coalesce(v_name, 'תלמיד פרטי'), 'personal', p_student_id, true)
      returning id into v_class;
    end if;
    insert into public.class_students (class_id, course_id, student_id) values (v_class, p_course_id, p_student_id);
  end if;

  -- assignments this teacher already gave the student in this course appear on the personal page
  insert into public.assignment_classes (assignment_id, class_id)
  select a.id, v_class from public.assignments a
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = p_student_id
   where a.course_id = p_course_id and a.owner_id = v_uid
  on conflict do nothing;

  return jsonb_build_object('ok', true, 'class_id', v_class);
end $function$;
revoke all on function public.ensure_personal_class(uuid, uuid) from public, anon;
grant execute on function public.ensure_personal_class(uuid, uuid) to authenticated;

-- 3. the student's classes carry their kind (the student page shows a personal class as "my lessons with the teacher")
CREATE OR REPLACE FUNCTION public.my_classes()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('class_id', c.id, 'class_title', c.title, 'course_id', co.id, 'course_title', co.title,
                                               'kind', c.kind)
                            order by co.title, c.title), '[]'::jsonb)
  from public.class_students cs join public.classes c on c.id = cs.class_id join public.courses co on co.id = c.course_id
  where cs.student_id = (select auth.uid())
$function$;

CREATE OR REPLACE FUNCTION public.my_board_notifications(p_limit integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]'::jsonb) from (
    select n.created_at, jsonb_build_object('id', n.id, 'post_id', n.post_id, 'class_id', n.class_id, 'class_title', c.title,
             'course_id', c.course_id, 'excerpt', left(p.body, 140), 'created_at', n.created_at, 'read_at', n.read_at,
             'kind', c.kind) as j
    from public.board_notifications n
    join public.class_posts p on p.id = n.post_id
    join public.classes c on c.id = n.class_id
    where n.recipient_id = (select auth.uid()) and n.read_at is null
      and exists (select 1 from public.class_students cs where cs.class_id = n.class_id and cs.student_id = n.recipient_id)
    order by n.created_at desc
    limit greatest(1, least(coalesce(p_limit, 30), 100))) x;
$function$;

-- 4. recipients: a private student = not in a regular class of the course (a personal class does not count);
--    a personal class is never a "class" recipient; assigning to a private student links the assignment to their personal page
CREATE OR REPLACE FUNCTION public.assign_recipients(p_assignment_id uuid, p_class_ids uuid[], p_private_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_a public.assignments;
  v_classes uuid[] := coalesce(p_class_ids, '{}');
  v_private uuid[] := coalesce(p_private_ids, '{}');
  v_cand uuid[];
  v_before int; v_after int; v_skipped int;
begin
  if v_uid is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select a.* into v_a from public.assignments a where a.id = p_assignment_id and a.owner_id = v_uid;
  if v_a.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if v_a.status = 'closed' then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  if cardinality(v_classes) > 100 or cardinality(v_private) > 500 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;

  -- כל כיתה: כיתה רגילה של אותו קורס ושל המורה (כיתה אישית אינה נמענת-כיתה)
  if exists (select 1 from unnest(v_classes) c(id) where not exists
      (select 1 from public.classes k where k.id = c.id and k.course_id = v_a.course_id and k.owner_id = v_uid and k.kind = 'class'))
  then return jsonb_build_object('ok', false, 'reason', 'class_not_in_course'); end if;

  -- כל תלמיד פרטי: תלמיד פעיל של המורה, רשום לקורס, ואינו חבר בכיתה רגילה של הקורס (אחרת הוא נמען דרך הכיתה)
  if exists (select 1 from unnest(v_private) s(id) where
      not exists (select 1 from public.teacher_students t where t.teacher_id = v_uid and t.student_id = s.id and t.status = 'active')
      or not exists (select 1 from public.course_enrollments e where e.course_id = v_a.course_id and e.student_id = s.id)
      or exists (select 1 from public.class_students cs join public.classes k on k.id = cs.class_id
                  where cs.course_id = v_a.course_id and cs.student_id = s.id and k.kind = 'class'))
  then return jsonb_build_object('ok', false, 'reason', 'not_private_student'); end if;

  -- מועמדים = חברי הכיתות שהמורה מלמד כעת + הפרטיים. חברי כיתה שאינם תלמידים פעילים של המורה מדולגים (ונספרים).
  select coalesce(array_agg(distinct x.id), '{}') into v_cand from (
    select cs.student_id as id from public.class_students cs
      join public.teacher_students t on t.teacher_id = v_uid and t.student_id = cs.student_id and t.status = 'active'
     where cs.class_id = any (v_classes)
    union select unnest(v_private)) x;
  select count(distinct cs.student_id) into v_skipped from public.class_students cs
   where cs.class_id = any (v_classes) and not (cs.student_id = any (v_cand));

  -- התאמת שפה והרשמה (כמו הטריגר הקיים), כשגיאה מובנית ולא כחריגה באמצע
  if exists (select 1 from unnest(v_cand) s(id) where not exists
      (select 1 from public.course_enrollments e where e.course_id = v_a.course_id and e.student_id = s.id))
  then return jsonb_build_object('ok', false, 'reason', 'not_enrolled'); end if;
  if v_a.programming_language is not null and exists (select 1 from unnest(v_cand) s(id)
      join public.course_enrollments e on e.course_id = v_a.course_id and e.student_id = s.id
      where e.programming_language is distinct from v_a.programming_language)
  then return jsonb_build_object('ok', false, 'reason', 'recipient_language_mismatch'); end if;

  select count(*) into v_before from public.assignment_students where assignment_id = p_assignment_id;
  insert into public.assignment_classes (assignment_id, class_id)
    select p_assignment_id, c from unnest(v_classes) c on conflict do nothing;
  insert into public.assignment_classes (assignment_id, class_id)
    select p_assignment_id, cs.class_id from public.class_students cs join public.classes k on k.id = cs.class_id
     where cs.course_id = v_a.course_id and cs.student_id = any (v_private) and k.kind = 'personal'
    on conflict do nothing;
  insert into public.assignment_students (assignment_id, student_id)
    select p_assignment_id, s from unnest(v_cand) s on conflict do nothing;
  select count(*) into v_after from public.assignment_students where assignment_id = p_assignment_id;

  return jsonb_build_object('ok', true, 'students_added', v_after - v_before, 'recipients_total', v_after, 'skipped_not_active', v_skipped);
end $function$;

-- 5. a personal class has no join link, nobody can join it, and its member is not managed from a class roster
CREATE OR REPLACE FUNCTION public.create_join_link(p_class_id uuid, p_days integer DEFAULT 14, p_max_uses integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid := (select auth.uid()); v_token text; v_id uuid; v_exp timestamptz;
begin
  if v_uid is null or not private.is_teacher() or not private.owns_class(p_class_id)
     or exists (select 1 from public.classes where id = p_class_id and kind = 'personal') then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  if p_days is null or p_days not between 1 and 90 then raise exception 'Invalid expiry' using errcode = '22023'; end if;
  if p_max_uses is not null and p_max_uses not between 1 and 1000 then raise exception 'Invalid max uses' using errcode = '22023'; end if;
  perform 1 from public.classes where id = p_class_id for update;           -- serialise renew/create per class
  update public.class_join_links set revoked_at = now() where class_id = p_class_id and revoked_at is null;
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/', '-_'), '=');
  v_exp := now() + make_interval(days => p_days);
  insert into public.class_join_links (class_id, token, expires_at, max_uses, created_by)
  values (p_class_id, v_token, v_exp, p_max_uses, v_uid) returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_exp, 'max_uses', p_max_uses);
end $function$;

-- join link, join request approval and roster claim all enrol through this function
CREATE OR REPLACE FUNCTION private.enroll_into_class(p_class_id uuid, p_student_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_course uuid; v_owner uuid; v_ts text;
begin
  select c.course_id, co.owner_id into v_course, v_owner
    from public.classes c join public.courses co on co.id = c.course_id
   where c.id = p_class_id and not co.is_archived and c.kind = 'class';
  if v_course is null then return 'invalid'; end if;
  if exists (select 1 from public.class_students where class_id = p_class_id and student_id = p_student_id) then return null; end if;
  if exists (select 1 from public.class_students where course_id = v_course and student_id = p_student_id) then return 'other_class'; end if;
  select status into v_ts from public.teacher_students where teacher_id = v_owner and student_id = p_student_id;
  if v_ts = 'archived' then return 'blocked'; end if;
  insert into public.teacher_students (teacher_id, student_id) values (v_owner, p_student_id)
    on conflict (teacher_id, student_id) do nothing;
  insert into public.course_enrollments (course_id, student_id) values (v_course, p_student_id) on conflict do nothing;
  insert into public.class_students (class_id, course_id, student_id) values (p_class_id, v_course, p_student_id);
  return null;
end $function$;

-- moving a private student INTO a regular class stays allowed (they stop being private in that course);
-- nobody is added to or removed from a personal class from here
CREATE OR REPLACE FUNCTION public.set_class_member(p_class_id uuid, p_student_id uuid, p_member boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_course uuid;
begin
  select course_id into v_course from public.classes where id = p_class_id and kind = 'class';
  if v_course is null or not private.owns_course(v_course) then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  if p_member then
    delete from public.class_students where course_id = v_course and student_id = p_student_id;
    insert into public.class_students (class_id, course_id, student_id) values (p_class_id, v_course, p_student_id);
  else
    delete from public.class_students where class_id = p_class_id and student_id = p_student_id;
  end if;
end $function$;

-- 6. TeacherApp: a personal class can never be linked to a TeacherApp group (so it is never synced)
CREATE OR REPLACE FUNCTION public.ta_link_group(p_course_id uuid, p_group_id uuid, p_class_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid := (select auth.uid()); v_name text; v_class uuid := p_class_id;
begin
  if not private.is_ta_owner() then return jsonb_build_object('ok', false, 'reason', 'not_available'); end if;
  if not private.owns_course(p_course_id) then raise exception 'Course not found' using errcode = 'P0002'; end if;
  select g.name into v_name from teacherapp.study_groups g where g.id = p_group_id and g.archived_at is null;
  if v_name is null then return jsonb_build_object('ok', false, 'reason', 'group_not_found'); end if;
  if exists (select 1 from private.ta_group_links where ta_group_id = p_group_id) then
    return jsonb_build_object('ok', false, 'reason', 'already_linked');
  end if;
  if v_class is not null then
    if not exists (select 1 from public.classes c where c.id = v_class and c.course_id = p_course_id and c.owner_id = v_uid and c.kind = 'class') then
      raise exception 'Class not found' using errcode = 'P0002';
    end if;
    if exists (select 1 from private.ta_group_links where class_id = v_class) then
      return jsonb_build_object('ok', false, 'reason', 'class_linked');
    end if;
  else
    insert into public.classes (owner_id, course_id, title) values (v_uid, p_course_id, left(btrim(v_name), 120))
    returning id into v_class;
  end if;
  insert into private.ta_group_links (class_id, ta_group_id, owner_id) values (v_class, p_group_id, v_uid);
  return jsonb_build_object('ok', true, 'class_id', v_class);
end $function$;

insert into private.applied_migrations (version, name) values ('20261215000200', 'personal_class');
commit;
