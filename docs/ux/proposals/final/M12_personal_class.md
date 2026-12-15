# D23 / M12 — כיתה אישית נסתרת (`classes.kind`)

> **סטטוס (15.12.2026):** רץ בחי ב־15.12 ~17:50 UTC באישור Yoav ("מאשר את כל המיגרציות מראש", 15.12). הגרסה שרצה: `M12_migration.sql` (לא ה־SQL שלמטה, שהיה טיוטה). בדיקות: `docs/db/tests/m12_tests.py` (47/47). ביטול: `M12_rollback.sql` (מסרב כל עוד קיימת כיתה אישית).
> שינויים לעומת הטיוטה: עמודה `personal_student_id` (כיתה אישית חוזרת לאותו תלמיד), דרישת תלמיד פעיל של המורה, קישור מטלות קיימות לדף האישי, וחסימת כיתה אישית ב־`enroll_into_class`, `create_join_link`, `set_class_member`, `ta_link_group`. `my_classes` מחזירה `kind` ולא מסננת (התלמיד צריך את הסביבה האישית).


**החלטות:** `kind='personal'`; תלמיד אינו גם פרטי וגם בכיתה באותו קורס אצל אותו מורה (האילוץ הקיים `class_students UNIQUE(course_id, student_id)` כבר מבטיח זאת — כיתה אישית נספרת ככיתה); כיתה בקורס אחד ופרטי בשני מותר; **אין המרה אוטומטית** של 7 הרישומים; כיתה אישית לא מוצגת ברשימות, לא מסונכרנת ל־TeacherApp, אין קישור הצטרפות.

## SQL
```sql
alter table public.classes add column kind text not null default 'class' check (kind in ('class','personal'));

create or replace function public.ensure_personal_class(p_course_id uuid, p_student_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_class uuid; v_name text;
begin
  if not exists (select 1 from public.courses c where c.id = p_course_id and c.owner_id = v_uid) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.course_enrollments e where e.course_id = p_course_id and e.student_id = p_student_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_enrolled'); end if;
  select cs.class_id into v_class from public.class_students cs where cs.course_id = p_course_id and cs.student_id = p_student_id;
  if v_class is not null then
    return jsonb_build_object('ok', true, 'class_id', v_class,
      'personal', exists (select 1 from public.classes k where k.id = v_class and k.kind = 'personal'),
      'reason', null);
  end if;
  select coalesce(p.display_name, 'תלמיד') into v_name from public.profiles p where p.id = p_student_id;
  insert into public.classes (owner_id, course_id, title, kind, join_requires_approval)
    values (v_uid, p_course_id, left(v_name, 120), 'personal', true) returning id into v_class;
  insert into public.class_students (class_id, course_id, student_id) values (v_class, p_course_id, p_student_id);
  return jsonb_build_object('ok', true, 'class_id', v_class, 'personal', true);
end $$;
revoke all on function public.ensure_personal_class(uuid, uuid) from public, anon;
grant execute on function public.ensure_personal_class(uuid, uuid) to authenticated;
insert into private.applied_migrations (version, name) values ('<גרסה>', 'personal_class');
```
**נקודות שייבדקו מול ההגדרות החיות לפני הרצה:** שמות העמודות ב־`courses`/`profiles` (`owner_id`, `display_name`); אם `classes.owner_id` נקבע גם בטריגר; מי קורא `classes` (סינון `kind='class'` בקוד: רשימות מורה, בית, בורר נמענים, `my_classes` לתלמיד, סנכרון TeacherApp — **`my_classes` ופונקציות TeacherApp הן פונקציות חיות; השינוי בהן מוצג בנפרד כ־diff**).

## השפעה
- ללא `kind` בסינון, כיתה אישית תופיע ברשימות — לכן הקוד מתמזג **לפני** שנוצרת הראשונה (כיתה אישית נוצרת רק כשהמורה פותח "כרטיס תלמיד פרטי"; אין יצירה אוטומטית).
- `assign_recipients` יעודכן: "פרטי" = חבר בכיתה אישית של אותו מורה בקורס (ויחסום כיתה אישית כנמענת-כיתה).
- אין שינוי RLS, אין שינוי `lesson_available`.

## סיכון / שחזור
נמוך עד בינוני (שינוי `my_classes`). שחזור: מחיקת הכיתות האישיות (`delete … where kind='personal'` — פעולה הרסנית, באישור נפרד), ואז `drop function ensure_personal_class; alter table classes drop column kind;`.
