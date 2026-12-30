-- M25 — השתקת התראות טלפון לצ'אט קבוצה. גרסה 20261230000500. דרגת סיכון R0/R1: טבלה ופונקציות חדשות,
-- ו-chat_push_targets (מ-M23, משמשת רק את chat-push) מוחלפת כדי לדלג על מי שהשתיק את הקבוצה.
-- החלטת Yoav (30.12.2026 20:16): ההתראות פעילות כברירת מחדל; השתקה בפעמון בראש כל קבוצה; שיחה אישית עם המורה לא ניתנת להשתקה.
-- כל משתמש משתיק רק לעצמו, ורק צ'אט כיתה (kind = 'class') שיש לו גישה אליו עכשיו.
-- אין קשר ל-chat_threads.muted (סגירת כתיבה בידי המורה). נתונים קיימים: ללא שינוי.
-- שחזור: docs/db/rollback/20261230000500_chat_notify_off_rollback.sql
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261230000300') then
    raise exception 'Run 20261230000300_push_subscriptions.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261230000500') then
    raise exception 'Migration 20261230000500 already applied.';
  end if;
end $$;

create table public.chat_notify_off (
  thread_id   uuid not null references public.chat_threads (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (thread_id, user_id)
);
create index chat_notify_off_user_idx on public.chat_notify_off (user_id);
comment on table public.chat_notify_off is 'M25: class chats a user muted for phone notifications. Written only through set_chat_notify.';
alter table public.chat_notify_off enable row level security;
revoke all on public.chat_notify_off from public, anon, authenticated;

-- מצב הפעמון בשיחה פתוחה: האם אפשר להשתיק (רק קבוצה) והאם הושתקה
create function public.chat_notify_state(p_thread_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_kind text;
begin
  if private.chat_access(p_thread_id) is null then raise exception 'Chat not found' using errcode = 'P0002'; end if;
  select kind into v_kind from public.chat_threads where id = p_thread_id;
  return jsonb_build_object('ok', true, 'can_mute', v_kind = 'class',
    'muted', exists (select 1 from public.chat_notify_off o where o.thread_id = p_thread_id and o.user_id = (select auth.uid())));
end;
$$;

create function public.set_chat_notify(p_thread_id uuid, p_muted boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_kind text;
begin
  if private.chat_access(p_thread_id) is null then raise exception 'Chat not found' using errcode = 'P0002'; end if;
  select kind into v_kind from public.chat_threads where id = p_thread_id;
  if v_kind <> 'class' then return jsonb_build_object('ok', false, 'reason', 'not_class'); end if;
  if coalesce(p_muted, false) then
    insert into public.chat_notify_off (thread_id, user_id) values (p_thread_id, (select auth.uid())) on conflict do nothing;
  else
    delete from public.chat_notify_off where thread_id = p_thread_id and user_id = (select auth.uid());
  end if;
  return jsonb_build_object('ok', true, 'muted', coalesce(p_muted, false));
end;
$$;

revoke all on function public.chat_notify_state(uuid) from public, anon;
revoke all on function public.set_chat_notify(uuid, boolean) from public, anon;
grant execute on function public.chat_notify_state(uuid) to authenticated;
grant execute on function public.set_chat_notify(uuid, boolean) to authenticated;

-- chat_push_targets: כמו ב-M23, ובנוסף מדלגת על מי שהשתיק את הקבוצה
create or replace function public.chat_push_targets(p_message_id uuid, p_author uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.chat_messages;
  t public.chat_threads;
  v_author_name text;
  v_class_title text;
  v_subs jsonb;
begin
  delete from private.push_sent where sent_at < now() - interval '2 days';
  select * into m from public.chat_messages where id = p_message_id;
  if m.id is null or m.author_id is distinct from p_author or m.deleted_at is not null
     or m.created_at < now() - interval '2 minutes' then
    return null;
  end if;
  insert into private.push_sent (message_id) values (m.id) on conflict do nothing;
  if not found then return null; end if;
  select * into t from public.chat_threads where id = m.thread_id;
  select coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), '')
    into v_author_name from public.profiles p where p.id = m.author_id;

  with recipients as (
    select t.teacher_id as user_id, 'teacher' as role
    where t.kind = 'direct' and exists (select 1 from public.teacher_students ts
            where ts.teacher_id = t.teacher_id and ts.student_id = t.student_id and ts.status = 'active')
    union
    select t.student_id, 'student'
    where t.kind = 'direct' and exists (select 1 from public.teacher_students ts
            where ts.teacher_id = t.teacher_id and ts.student_id = t.student_id and ts.status = 'active')
    union
    select co.owner_id, 'teacher'
    from public.classes c join public.courses co on co.id = c.course_id
    where t.kind = 'class' and c.id = t.class_id and c.kind = 'class'
    union
    select cs.student_id, 'student'
    from public.class_students cs join public.classes c on c.id = cs.class_id
    where t.kind = 'class' and cs.class_id = t.class_id and c.kind = 'class'
  )
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'role', r.role)), '[]'::jsonb)
    into v_subs
  from recipients r join public.push_subscriptions s on s.user_id = r.user_id
  where r.user_id is not null and r.user_id <> m.author_id
    and not exists (select 1 from public.chat_notify_off o where o.thread_id = t.id and o.user_id = r.user_id);

  if t.kind = 'class' then select c.title into v_class_title from public.classes c where c.id = t.class_id; end if;
  return jsonb_build_object('thread_id', t.id, 'kind', t.kind, 'author_name', v_author_name,
                            'class_title', v_class_title, 'subs', v_subs);
end;
$$;
revoke all on function public.chat_push_targets(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chat_push_targets(uuid, uuid) to service_role;

insert into private.applied_migrations (version, name) values ('20261230000500', 'chat_notify_off');

commit;
