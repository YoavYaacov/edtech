-- Rollback of 20261223000100_class_recipients (M16). Restores the two functions to their text before M16 and removes the
-- trigger and helper. Recipients added by M16 while it was live stay (they are real assignments the students got).
begin;
drop trigger if exists class_students_join_assignments on public.class_students;
drop function if exists private.class_join_assignments();

do $$
declare v_def text := pg_get_functiondef('public.publish_assignment(uuid)'::regprocedure);
begin
  v_def := replace(v_def, E'  perform private.sync_class_recipients(p_assignment_id);   -- M16\n', '');
  v_def := replace(v_def, E'  if not exists (select 1 from public.assignment_students where assignment_id = p_assignment_id)\n     and not exists (select 1 from public.assignment_classes where assignment_id = p_assignment_id) then   -- M16\n',
                          E'  if not exists (select 1 from public.assignment_students where assignment_id = p_assignment_id) then\n');
  if position('M16' in v_def) > 0 then raise exception 'publish_assignment rollback incomplete'; end if;
  execute v_def;
end $$;

do $$
declare v_def text := pg_get_functiondef('public.assign_recipients(uuid,uuid[],uuid[])'::regprocedure);
begin
  v_def := replace(v_def, E'      join public.course_enrollments e2 on e2.course_id = v_a.course_id and e2.student_id = cs.student_id   -- M16\n', '');
  v_def := replace(v_def, E'       and (v_a.programming_language is null or e2.programming_language = v_a.programming_language)   -- M16\n', '');
  if position('M16' in v_def) > 0 then raise exception 'assign_recipients rollback incomplete'; end if;
  execute v_def;
end $$;

drop function if exists private.sync_class_recipients(uuid);
delete from private.applied_migrations where version = '20261223000100';
commit;
