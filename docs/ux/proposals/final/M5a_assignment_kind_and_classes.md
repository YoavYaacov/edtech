# M5א — סוג מטלה, הגדרות עזרים וחשיפה, אופן תיעוד ושיוך לכיתות (גרסה 3, לאישור סופי)

**סטטוס: לא אושר להרצה ולא הורץ.** גרסה 2 משלבת את החלטות 09.12. נבדק מול המסד החי (קריאה בלבד): מבנה, RLS, הענקות, פונקציות, טריגרים.

## 1. ממצאי בדיקה בפועל (שינו את ההצעה)
| ממצא | משמעות |
|---|---|
| ל־`authenticated` יש הענקות ברמת עמודה על `assignments`; עמודות חדשות אינן נגישות בלי הענקה | בגרסה 1 חסרו הענקות — הקוד לא היה יכול לקרוא/לכתוב את העמודות. נוספו. |
| ברירות מחדל של סכמת `public` מעניקות הרשאות מלאות גם ל־`anon` על טבלאות חדשות | בטבלה החדשה: `revoke all` ואז הענקה מפורשת. |
| 26 מטלות קיימות (לא 25) | עודכן. |
| רמזים ופתרונות נמצאים בטבלאות נפרדות (`assignment_question_hints/solutions`); תלמיד קורא רק כשיש שורת `question_reveals`, ושורות כאלה נכתבות רק ב־`reveal_hint`/`reveal_solution` (אין INSERT ישיר) | אין חשיפה בקריאה ישירה כיום. אכיפת ההגדרות החדשות תתבצע ב־M6ב. |
| `has_reveal` ב־RLS בודק רק שקיימת שורת חשיפה — לא את ההגדרה העדכנית | **פער ל־M6ב:** תלמיד שכבר צפה ימשיך לקרוא גם אחרי שמורה חסם. לשמור "תיעוד חשיפה" (מאושר) ולהחליט ב־M6ב אם התוכן עצמו נחסם (הצעה: כן, לפי ההגדרה העדכנית). |
| טריגר קיים `assignments_check_language` ו־`set_updated_at` | הטריגר החדש משתלב; אין התנגשות. |
| אין פונקציה/תצוגה ב־`teacherapp*` שמתייחסת ל־`assignments` | אין השפעה על TeacherApp. |
| `question_reveals` אינו נמחק בעת שינוי הגדרות | היסטוריית שימוש נשמרת מעצם התכנון. |

## 2. החלטות תכנון
**א. מועדי חשיפה.** לכל אחד משני העזרים (תשובה סופית, פתרון מלא) יש `*_visibility` (מצב) ו־`*_reveal_at timestamptz` (אופציונלי). משמעות: התנאי של המצב **וגם** `now() >= reveal_at`. כך "ב־18:00 ללא תנאי" = `open` + מועד; "אחרי הגשה ולא לפני מחר 08:00" = `after_question_done` + מועד. `timestamptz` שומר שעה מדויקת; הממשק מציג ומזין בשעון ישראל. לא נוסף ערך מצב חדש. מועד אינו מותר כשהמצב `never`.

**ב. אופן תיעוד עבודת התלמיד — מוצע להוסיף כבר ב־M5א** (עמודה אחת `response_mode`: `progress_only` / `final_answer` / `full_solution`).
נימוקים: (1) זה ציר הגדרה נוסף על המטלה, לא התנהגות — עמודה אחת עולה פחות מגרסת migration נפרדת; (2) הטופס החדש ואכיפת M6 צריכים אותו מההתחלה, אחרת יחזרו לשנות את אותה טבלה; (3) הוא נפרד מ־`kind` (תלמיד יכול לקבל "תרגול מודרך" ולתעד רק התקדמות). **מה לא נכלל:** אחסון סימוני התקדמות — מוצע ב־M6א (שימוש חוזר ב־`answers` עם סטטוס, לאחר בדיקת האם `content` מקבל ערך ריק). ב־M5א זו הגדרה בלבד. בחלופה, ללא `response_mode` ב־M5א, יידרש ALTER נוסף ובדיקת הרשאות נוספת — לכן ההמלצה להכניס.
משמעות `after_question_done`: בהגשת תשובה (`final_answer`/`full_solution`) או בסימון "סיימתי" (`progress_only`).

**ג. מטלות קיימות — kind = NULL.** כל העמודות החדשות **ללא ברירת מחדל ו־nullable**. NULL = התנהגות ישנה לצמיתות (לא "מודרך"). האכיפה בפונקציות החיות (M6ב) חייבת לכלול ענף ישן מפורש `kind is null → ההתנהגות הנוכחית` לאורך כל השלבים. אילוץ DB: או שכל הצירים NULL (מטלה ישנה), או שכולם מוגדרים (מטלה חדשה) — אין מצב חצי־מוגדר.

**ד. שלמות — שילוב בלתי אפשרי מול חריג לגיטימי.**
| נחסם ב־DB (אינו יכול לקרות) | מותר (גמישות המורה) |
|---|---|
| `after_submission` כשהמטלה אינה דורשת הגשה — אין אירוע שיפתח את העזר, הוא יינעל לתמיד בלי שהמורה ידע | פתרון פתוח לפני תשובה; תשובה פתוחה ופתרון סגור; רמזים כבויים עם פתרון פתוח |
| מועד חשיפה כשהמצב `never` | מועד חשיפה אחרי מועד ההגשה; מועד חשיפה לפני מועד ההגשה |
| ערכי enum לא חוקיים; מטלה חצי־מוגדרת | חשיפה מיידית (`open`) של הכול; `hints_staged` עם `hints_enabled=false` (מתעלמים) |
בממשק (לא ב־DB): אזהרה לא חוסמת כשפתרון נחשף לפני מועד ההגשה. שינוי מ"דורש הגשה" ל"לא דורש" כשיש חשיפה מסוג `after_submission` ייחסם בשגיאה — הממשק ישנה את שניהם יחד.

**ה. שינוי עזרים אחרי פרסום (מאושר).** הרמזים, החשיפה המדורגת, מצבי התשובה והפתרון ומועדיהם ניתנים לעדכון בכל סטטוס (הענקת UPDATE ברמת עמודה; מדיניות ה־UPDATE הקיימת היא לבעלים). `kind`, `response_mode`, `submission_required`, `tracking_level` **נעולים לאחר פרסום** בטריגר — שינוים אחרי שתלמידים התחילו משנה את מהות המטלה. (אם תרצה גמישות גם בהם — מחליש את הטריגר; מחכה להחלטתך.) היסטוריית `question_reveals` לא נוגעת.

## 2.1 החלטות 09.12 (בוקר) שנכנסו לגרסה 3
- **נעילת ליבה לפי פעילות, לא לפי פרסום:** `kind`, `response_mode`, `submission_required`, `tracking_level` ניתנים לשינוי במטלה מפורסמת כל עוד לא נרשמה פעילות. **פעילות** = שורה ב־`answers` (שמירת טיוטה, הקלדה, סימון התקדמות ב־M6א, הגשה) או ב־`question_reveals` (רמז/פתרון). כניסה למסך וקריאה אינן כותבות שורה — אינן פעילות. נאכף בטריגר + נעילת `FOR SHARE` על שורת המטלה בכל פעילות ראשונה (מניעת תחרות).
- **tracking_level** = `full` / `progress` / `minimal` (לפי הטבלה שאושרה). זו רמת תצוגה למורה בלבד; המידע התפעולי (תשובות, הגשות, חשיפות, נעילה, הרשאות) נרשם תמיד. אינו בולם את חובת ההגשה. אין להסיק נכונות מדיווח עצמי (`progress_only`).
- **חשיפת פתרונות (`has_reveal`)** — M6ב: היסטוריית חשיפה אינה הרשאת צפייה; חסימה מחדש מונעת גישה גם בקריאה ישירה; מטלות ללא סיווג — התנהגות מקורית.

## 3. SQL מלא — קבצים בענף
`M5a_migration.sql` (גרסה `20261209000100`), `M5a_tests.sql` (40 בדיקות, טרנזקציה שמבוטלת תמיד), `M5a_rollback.sql`. הנוסח המלא הוצג גם בתשובה. ה־SQL נבדק תחבירית (parser) בלבד; **לא הורץ**. הנוסח שבהמשך הסעיף הוא גרסה 2 — הקובץ `M5a_migration.sql` גובר.

### (גרסה 2, לעיון בלבד)
גרסה: `20261209000100` (אחרי `20261119000600`, שם: `assignment_kind_and_classes`).
```sql
begin;

-- 1) עמודות: כולן nullable וללא ברירת מחדל. NULL = מטלה ישנה (התנהגות נוכחית).
alter table public.assignments
  add column kind                text,
  add column response_mode       text,
  add column submission_required boolean,
  add column hints_enabled       boolean,
  add column hints_staged        boolean,
  add column answer_visibility   text,
  add column answer_reveal_at    timestamptz,
  add column solution_visibility text,
  add column solution_reveal_at  timestamptz,
  add column tracking_level      text;

alter table public.assignments
  add constraint assignments_kind_chk check (kind in ('submission','guided','free')),
  add constraint assignments_response_mode_chk check (response_mode in ('progress_only','final_answer','full_solution')),
  add constraint assignments_answer_vis_chk check (answer_visibility in ('never','after_question_done','after_part_done','after_submission','open')),
  add constraint assignments_solution_vis_chk check (solution_visibility in ('never','after_question_done','after_part_done','after_submission','open')),
  add constraint assignments_tracking_chk check (tracking_level in ('full','progress','light')),
  -- או מטלה ישנה (הכול NULL) או מטלה מוגדרת במלואה
  add constraint assignments_axes_all_or_none_chk check (
    (kind is null and response_mode is null and submission_required is null and hints_enabled is null and hints_staged is null
       and answer_visibility is null and solution_visibility is null and tracking_level is null
       and answer_reveal_at is null and solution_reveal_at is null)
    or
    (kind is not null and response_mode is not null and submission_required is not null and hints_enabled is not null and hints_staged is not null
       and answer_visibility is not null and solution_visibility is not null and tracking_level is not null)),
  -- שילוב בלתי אפשרי: חשיפה לאחר הגשה במטלה שאין בה הגשה
  add constraint assignments_submission_vis_chk check (
    submission_required is not false
    or (answer_visibility is distinct from 'after_submission' and solution_visibility is distinct from 'after_submission')),
  -- מועד חשיפה אינו מוגדר כשהעזר סגור
  add constraint assignments_answer_at_chk check (answer_reveal_at is null or answer_visibility is distinct from 'never'),
  add constraint assignments_solution_at_chk check (solution_reveal_at is null or solution_visibility is distinct from 'never');

-- 2) הענקות ברמת עמודה (כמו שאר העמודות ב־assignments)
grant select (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, answer_reveal_at,
              solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
grant insert (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, answer_reveal_at,
              solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
grant update (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, answer_reveal_at,
              solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;

-- 3) נעילת מבנה אחרי פרסום (עזרים וחשיפה נשארים ניתנים לשינוי)
create function private.assignments_guard_structure() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and (
       new.kind is distinct from old.kind
    or new.response_mode is distinct from old.response_mode
    or new.submission_required is distinct from old.submission_required
    or new.tracking_level is distinct from old.tracking_level) then
    raise exception 'Assignment structure is locked after publish' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger assignments_guard_structure before update on public.assignments
  for each row execute function private.assignments_guard_structure();

-- 4) שיוך מטלה לכיתות (תצוגה וסיכום בלבד — אינו מעניק גישה)
create table public.assignment_classes (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  class_id      uuid not null references public.classes(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (assignment_id, class_id)
);
create index assignment_classes_class_idx on public.assignment_classes (class_id);
alter table public.assignment_classes enable row level security;
revoke all on public.assignment_classes from public, anon, authenticated;
grant select, insert, delete on public.assignment_classes to authenticated;

create policy "assignment_classes: owner reads" on public.assignment_classes
  for select to authenticated using (private.owns_assignment(assignment_id));
create policy "assignment_classes: owner links own class of same course" on public.assignment_classes
  for insert to authenticated with check (
    private.owns_assignment(assignment_classes.assignment_id)
    and exists (select 1 from public.classes c join public.assignments a on a.id = assignment_classes.assignment_id
                where c.id = assignment_classes.class_id and c.course_id = a.course_id and c.owner_id = (select auth.uid())));
create policy "assignment_classes: owner unlinks" on public.assignment_classes
  for delete to authenticated using (private.owns_assignment(assignment_id));

insert into private.applied_migrations (version, name) values ('20261209000100', 'assignment_kind_and_classes');
commit;
```
קובץ ה־migration יישמר ב־`supabase/migrations/20261209000100_assignment_kind_and_classes.sql` רק לאחר אישור והרצה.

## 4. בדיקות מקדימות (קריאה בלבד)
1. אין עמודות בשם אלה ב־`assignments` ואין טבלה `assignment_classes`; הגרסה `20261209000100` אינה רשומה.
2. `count(*)` של `assignments` = 26 (תיעוד לפני).
3. טריגרים קיימים: `assignments_check_language`, `assignments_set_updated_at` בלבד.
4. אין צרכן ב־`teacherapp*` של `assignments` (נבדק בהצעה זו; לבדוק שוב ביום ההרצה).

## 5. בדיקות אחרי הרצה (קריאה בלבד)
עמודות ואילוצים קיימים; בכל 26 המטלות כל העמודות החדשות NULL וה־`status`/`due_at`/ספירת שאלות ללא שינוי; `assignment_classes` ריקה; `has_table_privilege('anon','public.assignment_classes','select')` = false; המדיניות והטריגר קיימים; רישום ב־`private.applied_migrations`.

## 6. בדיקות הרשאות ואבטחה (מוכנות; **טרם הורצו**)
**עיקרון:** כל בדיקת כתיבה רצה בתוך טרנזקציה שמסתיימת ב־`rollback`, עם נתוני דמה שנוצרים באותה טרנזקציה בלבד (מורה א׳, מורה ב׳, תלמיד נמען, תלמיד שאינו נמען, שני קורסים, כיתה לכל מורה). התחזות: `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"<uuid>","role":"authenticated"}', true);`. אין נגיעה בשורות אמיתיות; להרצה בלבד אחרי אישורך (אפשרות חלופית: ענף Supabase נפרד — כרוך בעלות, דורש אישור).

**חלק א — רלוונטי ל־M5א (נבדק מיד אחרי ההרצה):**
| # | טענה | תוצאה צפויה |
|---|---|---|
| A1 | תלמיד מנסה `update assignments set answer_visibility='open'` | 0 שורות/שגיאת הרשאה (אין UPDATE ל־RLS של תלמיד) |
| A2 | מורה ב׳ מנסה לעדכן עזרים במטלה של מורה א׳ | 0 שורות |
| A3 | מורה א׳ מקשר מטלה שלו לכיתה של מורה ב׳ | נדחה ב־with_check |
| A4 | מורה א׳ מקשר מטלה לכיתה שלו מקורס אחר | נדחה |
| A5 | מורה ב׳ קורא/מוחק שורת `assignment_classes` של א׳ | 0 שורות |
| A6 | תלמיד (נמען וגם חבר בכיתה המקושרת) קורא `assignment_classes` | 0 שורות — אין SELECT לתלמיד |
| A7 | תלמיד חבר בכיתה מקושרת שאינו ב־`assignment_students` קורא את המטלה / שאלותיה | 0 שורות (גישה רק לפי `is_recipient`) |
| A8 | `anon` מנסה select/insert על `assignment_classes` | שגיאת הרשאה |
| A9 | מורה מנסה להכניס מטלה חצי־מוגדרת / `after_submission` עם `submission_required=false` / מועד עם `never` | נכשל באילוץ |
| A10 | שינוי `kind`/`response_mode`/`submission_required` במטלה מפורסמת | נכשל בטריגר; שינוי `hints_enabled`/`solution_reveal_at` מצליח |
| A11 | תלמיד נמען קורא `assignment_question_solutions`/`hints` בלי שורת חשיפה | 0 שורות (נבדק גם מול המצב הנוכחי) |
| A12 | תלמיד נמען מנסה `insert into question_reveals` ישירות | שגיאת הרשאה |

**חלק ב — אכיפה, נדחה ל־M6ב** (תלוי בפונקציות החדשות): אכיפת מצבי חשיפה ומועדים ב־`reveal_hint`/`reveal_solution`; חסימת תוכן שנחשף כשהמורה סגר אחר כך; ענף `kind is null` בהתנהגות הישנה; מועד חשיפה בגבולות (שנייה לפני/אחרי); תלמיד שאינו נמען מקבל 42501.

## 7. החזרה לאחור
- **לפני שנכתבו נתונים חדשים** (אין מטלה עם `kind` ואין שורת `assignment_classes`): `begin; drop table public.assignment_classes; drop trigger assignments_guard_structure on public.assignments; drop function private.assignments_guard_structure(); alter table public.assignments drop column kind, drop column response_mode, drop column submission_required, drop column hints_enabled, drop column hints_staged, drop column answer_visibility, drop column answer_reveal_at, drop column solution_visibility, drop column solution_reveal_at, drop column tracking_level; delete from private.applied_migrations where version='20261209000100'; commit;` (הסרת העמודות מסירה אוטומטית את האילוצים וההענקות שלהן).
- **אחרי שנכתבו נתונים:** לא מוחקים. הסכמה תוספתית ואינה משפיעה על הקוד הישן — מחזירים את הקוד (לא ממזגים / מחזירים commit). אם נדרשת הסרה: קודם גיבוי `create table private.assignments_axes_backup as select id, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level from public.assignments where kind is not null; create table private.assignment_classes_backup as select * from public.assignment_classes;` ואז רק אז ההסרה מלמעלה, באישור נפרד.

## 8. תאימות
- **קוד חי (לא ממוזג):** לא קורא את העמודות; אין `select *` על `assignments` (נבדק 07.12). `submit_answer`, `reveal_*`, `publish_assignment` אינן משתנות.
- **TeacherApp:** אין נגיעה ב־`teacherapp*`; אין תלות מצידם ב־`assignments`.
- **M5ב:** `assign_recipients` יכתוב ל־`assignment_students` ול־`assignment_classes`; מדיניות ה־INSERT כאן נשארת ככלל הגנה.
- **M6א:** משתמש ב־`submission_required`, `response_mode`; אחסון התקדמות — שם.
- **M6ב:** ענף `kind is null` מפורש; קריאת ההגדרות בזמן הקריאה (שינוי אחרי פרסום נאכף מיד); סגירת `has_reveal` לפי הגדרה עדכנית.
- **M8:** אין תלות במבנה כאן.
- **M12 (כיתה אישית):** כיתה אישית תיווסף ל־`classes` ולכן מדיניות `assignment_classes` תעודכן אז כך שלא ניתן לשייך מטלה לכיתה אישית דרך הממשק הרגיל; M12 צריך להצהיר זאת.

## 9. נקודות פתוחות לאישורך
1. נעילת `kind`/`response_mode`/`submission_required`/`tracking_level` אחרי פרסום (ברירת מחדל מוצעת: נעול).
2. הכללת `response_mode` ב־M5א (המלצה: כן).
3. `tracking_level` נשמר כפי שהיה בגרסה 1 (ציר רביעי) — אם אינו דרוש, יוסר לפני ההרצה.
4. אישור מפורש להרצה — **טרם ניתן**.
