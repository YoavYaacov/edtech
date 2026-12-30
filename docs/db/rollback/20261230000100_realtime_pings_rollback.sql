-- שחזור M20 (20261230000100_realtime_pings). מסיר את כל מה שהמיגרציה הוסיפה. לא נוגע בנתונים.
-- אחרי ההרצה האפליקציה ממשיכה לעבוד כמו לפני: המסכים חוזרים לרענון התקופתי.
begin;
drop policy if exists hevanti_rt_listen on realtime.messages;
drop trigger if exists rt_class_posts on public.class_posts;
drop trigger if exists rt_class_post_comments on public.class_post_comments;
drop trigger if exists rt_class_files on public.class_files;
drop trigger if exists rt_class_links on public.class_links;
drop trigger if exists rt_topic_study_status on public.topic_study_status;
drop trigger if exists rt_lesson_early_access on public.lesson_early_access;
drop trigger if exists rt_assignment_classes on public.assignment_classes;
drop trigger if exists rt_classes on public.classes;
drop trigger if exists rt_class_students on public.class_students;
drop trigger if exists rt_chat_messages on public.chat_messages;
drop trigger if exists rt_lessons on public.lessons;
drop trigger if exists rt_topics on public.topics;
drop trigger if exists rt_assignments on public.assignments;
drop trigger if exists rt_assignment_students on public.assignment_students;
drop trigger if exists rt_assignment_progress on public.assignment_progress;
drop trigger if exists rt_notifications on public.notifications;
drop trigger if exists rt_board_notifications on public.board_notifications;
drop function if exists private.rt_class_row(), private.rt_post_comment(), private.rt_class_update(), private.rt_class_member(),
  private.rt_chat_message(), private.rt_lesson(), private.rt_topic(), private.rt_assignment(),
  private.rt_assignment_student(), private.rt_progress(), private.rt_notification();
drop function if exists private.rt_can_listen(text), private.rt_ping_course(uuid, text), private.rt_ping(text, text, jsonb);
delete from private.applied_migrations where version = '20261230000100';
commit;
