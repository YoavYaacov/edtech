-- ביטול M7. מוחק את טבלאות התמונות ואת הצילומים במטלות (תמונות שנוספו יאבדו מהמסד).
-- קבצי ה-bucket נשארים; את ה-bucket עצמו מוחקים רק כשהוא ריק (שלב 2, ידני, אחרי ריקון בדשבורד).
begin;
drop trigger if exists assignment_questions_snapshot_images on public.assignment_questions;
drop policy if exists "question-images: teacher uploads own" on storage.objects;
drop policy if exists "question-images: teacher reads own" on storage.objects;
drop policy if exists "question-images: student reads assigned" on storage.objects;
drop policy if exists "question-images: teacher deletes unused" on storage.objects;
drop function if exists public.add_question_image(uuid, text, text, integer, integer, smallint);
drop function if exists public.update_question_image(uuid, text);
drop function if exists public.remove_question_image(uuid);
drop table if exists public.assignment_question_images;
drop table if exists public.question_images;
drop function if exists private.snapshot_question_images();
drop function if exists private.student_sees_question_image(text);
drop function if exists private.question_image_deletable(text);
drop function if exists private.owns_question_image_upload_path(text);
drop function if exists private.student_sees_aq(uuid);
delete from private.applied_migrations where version = '20261213000100';
commit;
-- שלב 2 (רק אחרי ריקון): delete from storage.buckets where id = 'question-images' and not exists (select 1 from storage.objects where bucket_id = 'question-images');
