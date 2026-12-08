# M7א — תמונות לשאלות: bucket פרטי, טבלאות ו־RLS (ללא שינוי התנהגות)

**החלטות (D14):** bucket פרטי; שורה לכל תמונה; PNG/JPEG/WebP עד 5MB; ללא SVG; אלט־טקסט חובה לנגישות; תצוגה דרך signed URL קצר. **עדכון:** התמונות הן **קבצים מצורפים לשאלה/לסעיף**, ולא תחביר Markdown בתוך הטקסט (עורך E1 לא משתנה; מונע ציור תמונות חיצוניות דרך Markdown ו־XSS/מעקב).
המלצה: `part_id uuid null` כבר עכשיו (ללא FK עד M8) כדי למנוע migration נוסף.

## SQL
```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('question-images','question-images', false, 5242880, array['image/png','image/jpeg','image/webp']);

create table public.question_images (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete restrict,
  part_id uuid,
  owner_id uuid not null default (select auth.uid()),
  path text not null unique check (path like owner_id::text || '/%'),
  mime_type text not null check (mime_type in ('image/png','image/jpeg','image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  width integer, height integer,
  alt_text text not null default '',
  position smallint not null default 0,
  created_at timestamptz not null default now()
);
create index question_images_question_idx on public.question_images (question_id, position);
alter table public.question_images enable row level security;
create policy "question_images: owner all" on public.question_images
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid())
    and exists (select 1 from public.questions q where q.id = question_id));  -- RLS של questions מגביל לבעלים

create table public.assignment_question_images (
  assignment_question_id uuid not null references public.assignment_questions(id) on delete cascade,
  part_id uuid,
  path text not null, mime_type text not null, alt_text text not null default '',
  width integer, height integer, position smallint not null default 0,
  primary key (assignment_question_id, position)
);
alter table public.assignment_question_images enable row level security;
create policy "aqi: owner or recipient reads" on public.assignment_question_images
  for select to authenticated using (
    exists (select 1 from public.assignment_questions q join public.assignments a on a.id = q.assignment_id
            where q.id = assignment_question_id and (a.owner_id = (select auth.uid())
              or (a.status = 'published' and exists (select 1 from public.assignment_students s
                    where s.assignment_id = a.id and s.student_id = (select auth.uid()))))));

-- storage.objects: בעלים כותב/מוחק רק תחת <owner_id>/…; קריאה: בעלים, או נמען למטלה שמפנה לנתיב
create policy "qimg: owner writes" on storage.objects for insert to authenticated
  with check (bucket_id='question-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "qimg: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id='question-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "qimg: owner or recipient reads" on storage.objects for select to authenticated
  using (bucket_id='question-images' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.assignment_question_images i
               join public.assignment_questions q on q.id = i.assignment_question_id
               join public.assignments a on a.id = q.assignment_id and a.status = 'published'
               join public.assignment_students s on s.assignment_id = a.id and s.student_id = (select auth.uid())
               where i.path = name)));
insert into private.applied_migrations (version, name) values ('<גרסה>', 'question_images');
```
(טקסט policies על `storage.objects` ייבדק מול ה־policies הקיימים של ה־bucket `import-sources` לפני הרצה, כדי לא להתנגש.)

## החלטות לאישור
1. תמונה חובה לכל שאלה? (המלצה: **לא**, רק אפשרות; החובה של D14 חלה על שאלות חדשות שמוגדרות "זקוקות לתמונה"; שאלות קיימות לא משתנות.)
2. מגבלה: תמונה אחת לשאלה בהשקה (הטבלה מאפשרת יותר).
3. כיווץ בצד הלקוח לפני העלאה: כן.

## סיכון / שחזור
נוגע ב־Storage ובקריאת תלמידים: נדרשת בדיקת RLS עם מורה אחר ותלמיד מחוץ למטלה (נתוני דמה בלבד). שחזור: `drop table assignment_question_images, question_images;` + מחיקת policies + ריקון ומחיקת ה־bucket.
