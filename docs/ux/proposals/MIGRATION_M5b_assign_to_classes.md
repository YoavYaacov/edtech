# הצעת migration — M5ב: RPC `assign_to_classes`

> **עדכון 6.12 (20:11):** ההחלטות החדשות גוברות על הנוסח שלהלן; ראו `../planning/ROUND3_DECISIONS_AND_PLAN.md`. אכיפה בשרת: נמענים רק כיתות/פרטיים; תאימות למטלות היסטוריות; מעקב ומשוב לתלמיד נשמרים.


> **סטטוס: הצעה בלבד. לא הורצה. נדרש אישור נפרד, ורק אחרי אישור M5 (`assignment_classes`).**

## מטרה
פעולה אטומית אחת שמשייכת מטלה לכיתות ומוסיפה את התלמידים הנוכחיים של הכיתות כנמענים (D17), במקום סדרת כתיבות מהלקוח שעלולה להיכשל באמצע.

## SQL מוצע
```sql
create or replace function public.assign_to_classes(p_assignment_id uuid, p_class_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_course uuid;
  v_added int := 0;
begin
  select a.course_id into v_course from public.assignments a
   where a.id = p_assignment_id and a.owner_id = v_uid;
  if v_course is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if exists (select 1 from unnest(p_class_ids) c(id)
             where not exists (select 1 from public.classes k where k.id = c.id and k.course_id = v_course and k.owner_id = v_uid))
  then return jsonb_build_object('ok', false, 'reason', 'class_not_in_course'); end if;

  insert into public.assignment_classes (assignment_id, class_id)
    select p_assignment_id, unnest(p_class_ids) on conflict do nothing;

  insert into public.assignment_students (assignment_id, student_id)
    select p_assignment_id, cs.student_id from public.class_students cs
     where cs.class_id = any (p_class_ids) on conflict do nothing;
  get diagnostics v_added = row_count;
  return jsonb_build_object('ok', true, 'students_added', v_added);
end $$;
revoke all on function public.assign_to_classes(uuid, uuid[]) from public, anon;
grant execute on function public.assign_to_classes(uuid, uuid[]) to authenticated;
```
(לפני הרצה: אימות מול ה־RLS וההגדרות החיות של `assignment_students`, ושם קובץ/גרסה לפי המנגנון הקיים.)

## סיכונים והשפעה
- אין שינוי מבני. הפונקציה מוסיפה שורות בלבד, לא מוחקת ולא משנה קיימות (`on conflict do nothing`).
- SECURITY DEFINER עוקף RLS, ולכן הבעלות על המטלה ועל הכיתות נבדקת במפורש (למעלה). התלמידים נלקחים רק מכיתות הבעלים.
- תלמיד שמצטרף אחר כך לא מקבל מטלות אוטומטית (D17b); יוסף ביוזמת המורה.
- קוד חדש שיקרא לפונקציה ימתין למיזוג; לפני כן אין שינוי בהתנהגות הקיימת.

## החלטות פתוחות
1. האם להתיר שיוך למטלה שכבר פורסמה (הצעה: כן, תלמידים חדשים יראו אותה מיד).
2. האם הסרת כיתה מהמטלה מסירה גם את התלמידים (הצעה: לא; הסרה רק לפי כללי "ללא התחלה" הקיימים).

## שחזור
`drop function public.assign_to_classes(uuid, uuid[]);`. השורות שנוספו נשארות ואפשר להסירן בכללים הקיימים.

## עדכון 6.12
בהצעה החדשה `assign_to_classes` ידחה כיתות אישיות (`kind='personal'`) כשיתווספו (M12). אין שינוי נוסף. הוספת תלמיד חדש לכיתה אינה מוסיפה מטלות אוטומטית (D17b).
