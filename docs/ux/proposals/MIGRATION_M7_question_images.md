# הצעת migration — M7: תמונות לשאלות (Storage פרטי + טבלת תמונות) · D14

> **סטטוס: הצעה בלבד. לא הורצה. נדרש אישור מפורש (וגם יצירת bucket).** מצב קיים: אין עמודות תמונה ב־`questions`; יש bucket אחד פרטי (`import-sources`).

## החלטות מאושרות (D14)
Bucket פרטי; טבלת תמונות (שורה לכל תמונה, מאפשר כמה תמונות בעתיד); snapshot בפרסום מטלה; PNG/JPEG/WebP עד 5MB; ללא SVG; לפחות תמונה אחת לשאלה בהשקה.

## מבנה מוצע
```sql
-- 1) bucket פרטי עם הגבלות
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('question-images', 'question-images', false, 5242880, array['image/png','image/jpeg','image/webp']);

-- 2) תמונות בבנק השאלות
create table public.question_images (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete restrict,
  owner_id    uuid not null default (select auth.uid()),
  path        text not null unique,            -- '<owner_id>/<question_id>/<uuid>.<ext>'
  mime_type   text not null check (mime_type in ('image/png','image/jpeg','image/webp')),
  size_bytes  integer not null check (size_bytes between 1 and 5242880),
  width       integer, height integer,
  alt_text    text not null default '',        -- נגישות: תיאור חלופי
  position    smallint not null default 0,
  created_at  timestamptz not null default now()
);
create index question_images_question_idx on public.question_images (question_id, position);

-- 3) snapshot בפרסום: התמונה שבמטלה אינה משתנה כשהשאלה בבנק נערכת
create table public.assignment_question_images (
  assignment_question_id uuid not null references public.assignment_questions(id) on delete cascade,
  path        text not null, mime_type text not null, alt_text text not null default '',
  width integer, height integer, position smallint not null default 0,
  primary key (assignment_question_id, position)
);
```
**RLS (עקרונות; ייכתבו במלואם לפני הרצה):**
- `question_images`: בעל השאלה (קורא/מוסיף/מעדכן/מוחק לפי `private.owns_question` הקיים או שווה ערך); תלמידים לא קוראים.
- `assignment_question_images`: המורה הבעלים; תלמיד שמקבל את המטלה (`assignment_students`, מטלה `published`).
- `storage.objects` ל־`question-images`: בעלים כותב/מוחק רק תחת `owner_id/…`; קריאה לבעלים, ולתלמיד רק לנתיב שמופיע ב־`assignment_question_images` של מטלה שהוא נמען שלה. ההצגה בלקוח דרך signed URL קצר טווח.
- snapshot: `publish_assignment` יעתיק את שורות התמונות (שינוי בפונקציה קיימת: דורש הצגת ההגדרה החיה ואישור נפרד לשינוי).

## סיכונים
- נוגע ב־Storage ובהרשאות קריאה לתלמידים: דורש בדיקת RLS מלאה עם מורה אחר ותלמיד מחוץ למטלה.
- שינוי `publish_assignment` הוא הרגיש ביותר (פונקציה חיה בשימוש). מוצע להפריד: M7א טבלאות+bucket+RLS (ללא שינוי התנהגות), M7ב שינוי הפרסום.
- בדיקות כתיבה רק בנתוני דמה ובאישור (CLAUDE.md §4).
- אין שינוי בשאלות קיימות; הכול נוסף.

## החלטות פתוחות
1. תמונה חובה לכל שאלה בהשקה (D14) מול שאלות קיימות ללא תמונה: האם החובה חלה רק על שאלות חדשות/שפורסמו מחדש (הצעה: כן).
2. מגבלת כמות תמונות לשאלה בהשקה (הצעה: 1, הטבלה כבר מאפשרת יותר).
3. כיווץ/שינוי גודל בצד הלקוח לפני העלאה.

## שחזור
M7ב: החזרת הגדרת `publish_assignment` הקודמת. M7א: `drop table assignment_question_images, question_images;` ומחיקת ה־policies וה־bucket (אחרי ריקון). אין נתונים קיימים שייפגעו.

## עדכון 6.12 (סעיפים)
- בהחלטה על סעיפים (M8), תמונה עשויה להשתייך לסעיף. **המלצה:** להוסיף כבר ב־M7 עמודה `part_id uuid null` (ללא FK עד M8) ב־`question_images` וב־`assignment_question_images`, כדי לא לעשות מיגרציה נוספת. פתוח להחלטה.
- פתרון/תשובה סופית אינם תמונות ואינם מושפעים. M7 לא תלוי ב־M6.
