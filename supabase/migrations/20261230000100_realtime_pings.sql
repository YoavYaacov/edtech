-- M20 — עדכון חי ("פינג לרענון"). גרסה 20261230000100. דרגת סיכון R2 (טריגרים AFTER חדשים על טבלאות חיות + מדיניות RLS חדשה על realtime.messages).
-- מה זה מאפשר: כשמשהו משתנה (הודעת צ'אט, פוסט, קובץ, קישור, נושא שנפתח, שיעורון, מטלה, הגשה, התראה),
-- המסד שולח "פינג" קטן דרך Supabase Realtime (Broadcast מהמסד, ערוצים פרטיים). המסך הפתוח שומע אותו ומושך מחדש
-- את הנתונים בדרך הרגילה (אותן פונקציות ואותן הרשאות). הפינג עצמו לא מכיל תוכן: רק סוג השינוי ומזהה שיחה/מטלה.
-- ערוצים: 'u:<user_id>' (רק המשתמש עצמו) ו-'c:<class_id>' (בעל הכיתה, בעל הקורס, תלמיד בכיתה, התלמיד של כיתה אישית).
-- אין טבלה ב-publication של supabase_realtime ואין Postgres Changes. אין מדיניות INSERT, כך שלקוח לא יכול לשלוח פינג בעצמו.
-- כתיבה קיימת לא יכולה להיכשל בגלל זה: realtime.send תופס כל שגיאה, ו-private.rt_ping תופס שוב.
-- נתונים קיימים: ללא שינוי. אין שינוי בטבלה, בעמודה, בפונקציה קיימת או במדיניות קיימת.
-- עלות: אפס. Broadcast כלול בתוכנית החינמית (200 חיבורים בו-זמנית, 2 מיליון הודעות בחודש, נכון ל-30.12.2026).
-- שחזור: docs/db/rollback/20261230000100_realtime_pings_rollback.sql
begin;

-- ---------- 1. שליחת פינג אחד, פעם אחת לכל ערוץ+סוג בטרנזקציה ----------
create or replace function private.rt_ping(p_topic text, p_kind text, p_extra jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key  text := ';' || p_topic || '|' || p_kind || '|' || coalesce(p_extra->>'t', '') || coalesce(p_extra->>'a', '') || ';';
  v_sent text;
begin
  if p_topic is null or p_kind is null then return; end if;
  v_sent := coalesce(current_setting('hevanti.rt_sent', true), '');
  if position(v_key in v_sent) > 0 then return; end if;          -- כבר נשלח בטרנזקציה הזו (פעולה על הרבה שורות)
  perform set_config('hevanti.rt_sent', v_sent || v_key, true);
  perform realtime.send(jsonb_build_object('k', p_kind) || coalesce(p_extra, '{}'::jsonb), 'ping', p_topic, true);
exception when others then
  raise warning 'rt_ping: %', sqlerrm;                            -- לעולם לא מפיל את הכתיבה
end;
$$;

-- פינג לכל הכיתות של קורס (שיעורונים ונושאים שייכים לקורס)
create or replace function private.rt_ping_course(p_course_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_class uuid;
begin
  for v_class in select id from public.classes where course_id = p_course_id loop
    perform private.rt_ping('c:' || v_class, p_kind);
  end loop;
end;
$$;

-- ---------- 2. מי רשאי להאזין לערוץ (משמש את מדיניות ה-RLS) ----------
create or replace function private.rt_can_listen(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null or p_topic is null then false
    when p_topic = 'u:' || (select auth.uid())::text then true
    when p_topic ~ '^c:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then exists (
      select 1
      from public.classes c
      left join public.courses co on co.id = c.course_id
      where c.id = substr(p_topic, 3)::uuid
        and (c.owner_id = (select auth.uid())
             or co.owner_id = (select auth.uid())
             or c.personal_student_id = (select auth.uid())
             or exists (select 1 from public.class_students cs where cs.class_id = c.id and cs.student_id = (select auth.uid()))))
    else false
  end
$$;

-- ---------- 3. פונקציות הטריגר ----------
-- טבלאות עם class_id: הסוג מגיע כפרמטר של הטריגר
create or replace function private.rt_class_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then perform private.rt_ping('c:' || old.class_id, tg_argv[0]); end if;
  if tg_op <> 'DELETE' then perform private.rt_ping('c:' || new.class_id, tg_argv[0]); end if;
  return null;
end;
$$;

create or replace function private.rt_post_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_class uuid;
begin
  select class_id into v_class from public.class_posts where id = case when tg_op = 'DELETE' then old.post_id else new.post_id end;
  if v_class is not null then perform private.rt_ping('c:' || v_class, 'board'); end if;
  return null;
end;
$$;

create or replace function private.rt_class_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.layout is distinct from old.layout or new.title is distinct from old.title then
    perform private.rt_ping('c:' || new.id, 'layout');
  end if;
  return null;
end;
$$;

create or replace function private.rt_class_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  perform private.rt_ping('c:' || r.class_id, 'roster');
  perform private.rt_ping('u:' || r.student_id, 'classes');
  return null;
end;
$$;

create or replace function private.rt_chat_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  v_extra jsonb;
begin
  select id, kind, class_id, student_id, teacher_id into t
  from public.chat_threads where id = case when tg_op = 'DELETE' then old.thread_id else new.thread_id end;
  if t.id is null then return null; end if;
  v_extra := jsonb_build_object('t', t.id);
  if t.kind = 'class' then
    perform private.rt_ping('c:' || t.class_id, 'chat', v_extra);
  else
    perform private.rt_ping('u:' || t.student_id, 'chat', v_extra);
  end if;
  perform private.rt_ping('u:' || t.teacher_id, 'chat', v_extra);
  return null;
end;
$$;

create or replace function private.rt_lesson()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.published_version_id is not distinct from old.published_version_id
     and new.is_archived is not distinct from old.is_archived and new.title is not distinct from old.title
     and new.course_id is not distinct from old.course_id then
    return null;                                                   -- עריכה שלא משנה מה שהתלמיד רואה
  end if;
  if tg_op <> 'INSERT' then perform private.rt_ping_course(old.course_id, 'lessons'); end if;
  if tg_op <> 'DELETE' then perform private.rt_ping_course(new.course_id, 'lessons'); end if;
  return null;
end;
$$;

create or replace function private.rt_topic()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then perform private.rt_ping_course(old.course_id, 'topics'); end if;
  if tg_op <> 'DELETE' then perform private.rt_ping_course(new.course_id, 'topics'); end if;
  return null;
end;
$$;

-- מטלה שפורסמה ועכשיו השתנתה (סגירה, מועד, חשיפת תשובות...). עריכת טיוטה לא שולחת כלום.
create or replace function private.rt_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_extra jsonb := jsonb_build_object('a', new.id);
begin
  if old.status = 'draft' and new.status = 'draft' then return null; end if;
  for v_id in select class_id from public.assignment_classes where assignment_id = new.id loop
    perform private.rt_ping('c:' || v_id, 'asg', v_extra);
  end loop;
  for v_id in select student_id from public.assignment_students where assignment_id = new.id loop
    perform private.rt_ping('u:' || v_id, 'asg', v_extra);
  end loop;
  perform private.rt_ping('u:' || new.owner_id, 'progress', v_extra);
  return null;
end;
$$;

create or replace function private.rt_assignment_student()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_owner uuid;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  perform private.rt_ping('u:' || r.student_id, 'asg', jsonb_build_object('a', r.assignment_id));
  if tg_op = 'UPDATE' then
    select owner_id into v_owner from public.assignments where id = r.assignment_id;
    perform private.rt_ping('u:' || v_owner, 'progress', jsonb_build_object('a', r.assignment_id));
  end if;
  return null;
end;
$$;

create or replace function private.rt_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_owner uuid; v_asg uuid;
begin
  select a.owner_id, a.id into v_owner, v_asg
  from public.assignment_questions aq join public.assignments a on a.id = aq.assignment_id
  where aq.id = case when tg_op = 'DELETE' then old.assignment_question_id else new.assignment_question_id end;
  if v_owner is not null then perform private.rt_ping('u:' || v_owner, 'progress', jsonb_build_object('a', v_asg)); end if;
  return null;
end;
$$;

create or replace function private.rt_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.rt_ping('u:' || new.recipient_id, 'notify');
  return null;
end;
$$;

revoke all on function private.rt_ping(text, text, jsonb), private.rt_ping_course(uuid, text),
  private.rt_class_row(), private.rt_post_comment(), private.rt_class_update(), private.rt_class_member(),
  private.rt_chat_message(), private.rt_lesson(), private.rt_topic(), private.rt_assignment(),
  private.rt_assignment_student(), private.rt_progress(), private.rt_notification()
  from public, anon, authenticated;
revoke all on function private.rt_can_listen(text) from public, anon;
grant execute on function private.rt_can_listen(text) to authenticated;

-- ---------- 4. הטריגרים (כולם AFTER, לכל שורה) ----------
create trigger rt_class_posts after insert or update or delete on public.class_posts
  for each row execute function private.rt_class_row('board');
create trigger rt_class_post_comments after insert or delete on public.class_post_comments
  for each row execute function private.rt_post_comment();
create trigger rt_class_files after insert or update or delete on public.class_files
  for each row execute function private.rt_class_row('files');
create trigger rt_class_links after insert or update or delete on public.class_links
  for each row execute function private.rt_class_row('links');
create trigger rt_topic_study_status after insert or update or delete on public.topic_study_status
  for each row execute function private.rt_class_row('topics');
create trigger rt_lesson_early_access after insert or delete on public.lesson_early_access
  for each row execute function private.rt_class_row('lessons');
create trigger rt_assignment_classes after insert or delete on public.assignment_classes
  for each row execute function private.rt_class_row('asg');
create trigger rt_classes after update on public.classes
  for each row execute function private.rt_class_update();
create trigger rt_class_students after insert or delete on public.class_students
  for each row execute function private.rt_class_member();
create trigger rt_chat_messages after insert or update on public.chat_messages
  for each row execute function private.rt_chat_message();
create trigger rt_lessons after insert or update or delete on public.lessons
  for each row execute function private.rt_lesson();
create trigger rt_topics after insert or update or delete on public.topics
  for each row execute function private.rt_topic();
create trigger rt_assignments after update on public.assignments
  for each row execute function private.rt_assignment();
create trigger rt_assignment_students after insert or update of submitted_at or delete on public.assignment_students
  for each row execute function private.rt_assignment_student();
create trigger rt_assignment_progress after insert or update or delete on public.assignment_progress
  for each row execute function private.rt_progress();
create trigger rt_notifications after insert on public.notifications
  for each row execute function private.rt_notification();
create trigger rt_board_notifications after insert on public.board_notifications
  for each row execute function private.rt_notification();

-- ---------- 5. הרשאת האזנה לערוצים הפרטיים ----------
create policy hevanti_rt_listen on realtime.messages
  for select to authenticated
  using (extension = 'broadcast' and (select private.rt_can_listen((select realtime.topic()))));

insert into private.applied_migrations (version, name) values ('20261230000100', 'realtime_pings');

commit;
