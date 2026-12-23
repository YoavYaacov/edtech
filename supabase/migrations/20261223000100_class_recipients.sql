-- =====================================================================
-- Migration: 20261223000100_class_recipients   (M16, an assignment goes to a class, also to students who join later)
-- Asked for: Yoav 23.12.2026: he could not publish a draft to his CS class ("למה זה סדר הפעולות? ומה אם לא היה לי
--   תלמיד בדיקה?"). Until now an assignment reached only the students who existed at publish time, so a class with no
--   members could not get one, and a student who joined later got nothing.
--
--   * private.sync_class_recipients(assignment): makes every current member of the assignment's linked classes a
--     recipient, when they study the assignment's programming language and are the teacher's active students.
--   * public.publish_assignment: runs that sync first, and publishes also when a class is linked but has no members yet
--     (before: 'no_students'). Everything else in the function is unchanged (edited in place, anchored text checked).
--   * trigger class_students_join_assignments: a student added to a class (join link, teacher move, personal page) gets
--     the class's PUBLISHED assignments (not drafts, not closed) in their language.
--   * public.assign_recipients: class members who study another language are skipped (counted in skipped_not_active)
--     instead of refusing the whole class. Private students chosen one by one still refuse on a mismatch, as before.
--
-- Risk tier: R1. Two existing functions are edited in place (one condition each), one helper + one trigger added.
--   No table, column, row, policy or TeacherApp object is touched. No existing data changes.
-- Prerequisite: 20261222000100 (last applied migration).
-- Rollback: docs/db/rollback/20261223000100_class_recipients_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261222000100') then
    raise exception 'Run 20261222000100_answer_activity.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261223000100') then
    raise exception '20261223000100 already applied.';
  end if;
end $$;

-- 1. helper
create or replace function private.sync_class_recipients(p_assignment_id uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_a public.assignments; v_n integer;
begin
  select * into v_a from public.assignments where id = p_assignment_id;
  if v_a.id is null then return 0; end if;
  insert into public.assignment_students (assignment_id, student_id)
  select distinct v_a.id, cs.student_id
    from public.assignment_classes ac
    join public.class_students cs on cs.class_id = ac.class_id
    join public.teacher_students t on t.teacher_id = v_a.owner_id and t.student_id = cs.student_id and t.status = 'active'
    join public.course_enrollments e on e.course_id = v_a.course_id and e.student_id = cs.student_id
   where ac.assignment_id = v_a.id
     and (v_a.programming_language is null or e.programming_language = v_a.programming_language)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $function$;
revoke all on function private.sync_class_recipients(uuid) from public, anon, authenticated;

-- 2. publish_assignment: sync class members first; a linked class (even empty) is enough to publish
do $$
declare
  v_def text := pg_get_functiondef('public.publish_assignment(uuid)'::regprocedure);
  v_old text := E'  if not exists (select 1 from public.assignment_students where assignment_id = p_assignment_id) then\n    return jsonb_build_object(''ok'', false, ''reason'', ''no_students'');\n  end if;';
  v_new text := E'  perform private.sync_class_recipients(p_assignment_id);   -- M16\n  if not exists (select 1 from public.assignment_students where assignment_id = p_assignment_id)\n     and not exists (select 1 from public.assignment_classes where assignment_id = p_assignment_id) then   -- M16\n    return jsonb_build_object(''ok'', false, ''reason'', ''no_students'');\n  end if;';
begin
  if position(v_old in v_def) = 0 then raise exception 'publish_assignment: anchor not found, nothing changed'; end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- 3. assign_recipients: class members of another language are skipped, not a refusal
do $$
declare
  v_def text := pg_get_functiondef('public.assign_recipients(uuid,uuid[],uuid[])'::regprocedure);
  v_old text := E'    select cs.student_id as id from public.class_students cs\n      join public.teacher_students t on t.teacher_id = v_uid and t.student_id = cs.student_id and t.status = ''active''\n     where cs.class_id = any (v_classes)\n';
  v_new text := E'    select cs.student_id as id from public.class_students cs\n      join public.teacher_students t on t.teacher_id = v_uid and t.student_id = cs.student_id and t.status = ''active''\n      join public.course_enrollments e2 on e2.course_id = v_a.course_id and e2.student_id = cs.student_id   -- M16\n     where cs.class_id = any (v_classes)\n       and (v_a.programming_language is null or e2.programming_language = v_a.programming_language)   -- M16\n';
begin
  if position(v_old in v_def) = 0 then raise exception 'assign_recipients: anchor not found, nothing changed'; end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- 4. a student added to a class gets its published assignments
create or replace function private.class_join_assignments()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  insert into public.assignment_students (assignment_id, student_id)
  select a.id, new.student_id
    from public.assignment_classes ac
    join public.assignments a on a.id = ac.assignment_id
    join public.course_enrollments e on e.course_id = a.course_id and e.student_id = new.student_id
   where ac.class_id = new.class_id
     and a.status = 'published'
     and (a.programming_language is null or e.programming_language = a.programming_language)
     and exists (select 1 from public.teacher_students t
                  where t.teacher_id = a.owner_id and t.student_id = new.student_id and t.status = 'active')
  on conflict do nothing;
  return null;
end $function$;
revoke all on function private.class_join_assignments() from public, anon, authenticated;

create trigger class_students_join_assignments
  after insert on public.class_students
  for each row execute function private.class_join_assignments();

insert into private.applied_migrations (version, name) values ('20261223000100', 'class_recipients');

commit;
