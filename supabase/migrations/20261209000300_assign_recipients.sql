-- M5ב — public.assign_recipients. גרסה 20261209000300.
-- הורצה בייצור 13.12.2026 ~21:20 שעון ישראל, טרנזקציה אחת, באישור מפורש של Yoav ואחרי צילום מצב (מסלול א׳). גוף הפונקציה זהה (md5) לקובץ. ביטול: docs/ux/proposals/final/M5b_rollback.sql (ב־PR 36).
-- דרגת סיכון R2 (פונקציית SECURITY DEFINER חדשה שכותבת ל-assignment_students). פונקציה חדשה בלבד: שום קוד קיים אינו קורא לה.
-- שחזור: drop function public.assign_recipients(uuid, uuid[], uuid[]); (שורות שנוספו נשארות; מחיקתן לפי הכללים הקיימים).
begin;

create function public.assign_recipients(p_assignment_id uuid, p_class_ids uuid[], p_private_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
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

  -- כל כיתה: של אותו קורס ושל המורה
  if exists (select 1 from unnest(v_classes) c(id) where not exists
      (select 1 from public.classes k where k.id = c.id and k.course_id = v_a.course_id and k.owner_id = v_uid))
  then return jsonb_build_object('ok', false, 'reason', 'class_not_in_course'); end if;

  -- כל תלמיד פרטי: תלמיד פעיל של המורה, רשום לקורס, ואינו חבר בשום כיתה של הקורס (אחרת הוא נמען דרך הכיתה)
  if exists (select 1 from unnest(v_private) s(id) where
      not exists (select 1 from public.teacher_students t where t.teacher_id = v_uid and t.student_id = s.id and t.status = 'active')
      or not exists (select 1 from public.course_enrollments e where e.course_id = v_a.course_id and e.student_id = s.id)
      or exists (select 1 from public.class_students cs where cs.course_id = v_a.course_id and cs.student_id = s.id))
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
  insert into public.assignment_students (assignment_id, student_id)
    select p_assignment_id, s from unnest(v_cand) s on conflict do nothing;
  select count(*) into v_after from public.assignment_students where assignment_id = p_assignment_id;

  return jsonb_build_object('ok', true, 'students_added', v_after - v_before, 'recipients_total', v_after, 'skipped_not_active', v_skipped);
end $$;

revoke all on function public.assign_recipients(uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.assign_recipients(uuid, uuid[], uuid[]) to authenticated;

insert into private.applied_migrations (version, name) values ('20261209000300', 'assign_recipients');
commit;
