> **עדכון 09.12:** ה־SQL המעודכן (עם תיקונים שנמצאו בבדיקות מקומיות) נמצא ב־`M5b_migration.sql`, שחזור ב־`M5b_rollback.sql`, בדיקות ב־`docs/db/tests/m5b_m6a_tests.py`. הבלוק שלהלן היה טיוטה ראשונית. **לא הורץ במסד החי; אין אישור להרצה.**

# M5ב — RPC `assign_recipients` (כיתות + תלמידים פרטיים, אטומי)

**מטרה:** בחירה מרובה של כיתות ושל תלמידים פרטיים, ערבוב מותר, אכיפה בשרת. אין נמען "תלמיד בית־ספר בודד" מחוץ לשני אלה.
**לפני M12 "פרטי" = רשום לקורס ללא כיתה.** אחרי M12 = חבר בכיתה אישית; הפונקציה תעודכן אז (מוצג בהצעת M12).

## SQL
```sql
create or replace function public.assign_recipients(p_assignment_id uuid, p_class_ids uuid[], p_private_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_course uuid;
  v_before int; v_after int;
begin
  select a.course_id into v_course from public.assignments a where a.id = p_assignment_id and a.owner_id = v_uid;
  if v_course is null then raise exception 'Not allowed' using errcode = '42501'; end if;

  -- כל כיתה: של אותו קורס ושל המורה
  if exists (select 1 from unnest(coalesce(p_class_ids,'{}')) c(id) where not exists
      (select 1 from public.classes k where k.id = c.id and k.course_id = v_course and k.owner_id = v_uid))
  then return jsonb_build_object('ok', false, 'reason', 'class_not_in_course'); end if;

  -- כל פרטי: רשום לקורס, ואינו חבר בשום כיתה של הקורס (אחרת הוא נמען דרך הכיתה)
  if exists (select 1 from unnest(coalesce(p_private_ids,'{}')) s(id) where
      not exists (select 1 from public.course_enrollments e where e.course_id = v_course and e.student_id = s.id)
      or exists (select 1 from public.class_students cs where cs.course_id = v_course and cs.student_id = s.id))
  then return jsonb_build_object('ok', false, 'reason', 'not_private_student'); end if;

  select count(*) into v_before from public.assignment_students where assignment_id = p_assignment_id;

  insert into public.assignment_classes (assignment_id, class_id)
    select p_assignment_id, c from unnest(coalesce(p_class_ids,'{}')) c on conflict do nothing;
  insert into public.assignment_students (assignment_id, student_id)
    select p_assignment_id, cs.student_id from public.class_students cs where cs.class_id = any (coalesce(p_class_ids,'{}'))
    union select p_assignment_id, s from unnest(coalesce(p_private_ids,'{}')) s
    on conflict do nothing;

  select count(*) into v_after from public.assignment_students where assignment_id = p_assignment_id;
  return jsonb_build_object('ok', true, 'students_added', v_after - v_before, 'recipients_total', v_after);
end $$;
revoke all on function public.assign_recipients(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.assign_recipients(uuid, uuid[], uuid[]) to authenticated;
insert into private.applied_migrations (version, name) values ('<גרסה>', 'assign_recipients');
```

## ללא כפילויות
`assignment_students` כבר בעל מפתח ראשי `(assignment_id, student_id)` — תלמיד שמופיע גם דרך כיתה וגם ישירות נספר פעם אחת (`on conflict do nothing`). סיכום הנמענים בממשק נגזר מאותה טבלה.

## מה לא נעשה
אין הסרת נמענים (הסרה לפי הכללים הקיימים); אין הוספה אוטומטית של תלמיד שמצטרף אחר כך לכיתה (D17b); אין יצירת פוסט בלוח (D26). הטריגר הקיים `check_assignment_student` ממשיך לפעול על כל הוספה.

## החלטות לאישור
1. שיוך למטלה שכבר פורסמה: מותר (המלצה).
2. הסרת כיתה מהמטלה לא מסירה תלמידים (המלצה).

## סיכון / שחזור
פונקציה חדשה, SECURITY DEFINER עם בדיקת בעלות מפורשת; לא משנה התנהגות קיימת. שחזור: `drop function public.assign_recipients(uuid, uuid[], uuid[]);` (השורות שנוספו נשארות).
