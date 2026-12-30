-- M22 — התראות בטלפון (Web Push) על הודעת צ'אט חדשה. גרסה 20261230000200. דרגת סיכון R0/R1: אובייקטים חדשים בלבד.
-- מה זה מאפשר: מכשיר (טלפון/מחשב) שהמשתמש הפעיל בו התראות נרשם כאן. כשנשלחת הודעת צ'אט, האפליקציה של השולח
-- מבקשת מ-Edge Function בשם chat-push לשלוח התראה. הפונקציה קוראת ל-chat_push_targets (רק service_role), שבודקת
-- שההודעה אמיתית, של השולח, חדשה (עד 2 דקות) ולא נשלחה עליה התראה קודם, ומחזירה את המכשירים של מי שרשאי לקרוא אותה.
-- תוכן ההודעה לא נשלח בהתראה: רק שם השולח (ובצ'אט כיתה גם שם הכיתה) ו"הודעה חדשה".
-- נתונים קיימים: ללא שינוי. אין שינוי בטבלה, עמודה, פונקציה, טריגר או מדיניות קיימים. אין שינוי ב-TeacherApp.
-- עלות: אפס (שירותי הפוש של Google/Apple/Mozilla חינמיים; Edge Functions: 500,000 קריאות בחודש בתוכנית החינמית).
-- שחזור: docs/db/rollback/20261230000200_push_subscriptions_rollback.sql
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261215000300') then
    raise exception 'Run 20261215000300_chat.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261230000200') then
    raise exception 'Migration 20261230000200 already applied.';
  end if;
end $$;

-- ---------- 1. מכשירים רשומים ----------
-- endpoint = כתובת ייחודית שדפדפן המכשיר נותן. מכשיר שייך למשתמש אחד: התחברות של משתמש אחר באותו מכשיר מעבירה אותו.
create table public.push_subscriptions (
  endpoint    text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  p256dh      text not null check (char_length(p256dh) between 20 and 200),
  auth        text not null check (char_length(auth) between 8 and 100),
  user_agent  text check (char_length(user_agent) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
comment on table public.push_subscriptions is 'M22: Web Push devices. Written only through save/remove_push_subscription; read only by the chat-push Edge Function (service_role).';
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, delete on public.push_subscriptions to service_role;

-- הודעות שכבר נשלחה עליהן התראה (מונע שליחה כפולה). נמחק אוטומטית אחרי יומיים.
create table private.push_sent (
  message_id  uuid primary key references public.chat_messages (id) on delete cascade,
  sent_at     timestamptz not null default now()
);
create index push_sent_at_idx on private.push_sent (sent_at);
alter table private.push_sent enable row level security;
revoke all on private.push_sent from public, anon, authenticated;

-- ---------- 2. רישום וביטול מכשיר (המשתמש עצמו) ----------
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_me uuid := (select auth.uid());
begin
  if v_me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000
     or char_length(coalesce(p_p256dh, '')) not between 20 and 200 or char_length(coalesce(p_auth, '')) not between 8 and 100 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, v_me, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, updated_at = now();
  -- עד 10 מכשירים למשתמש: הישנים ביותר יוצאים
  delete from public.push_subscriptions s
  where s.user_id = v_me and s.endpoint in (
    select x.endpoint from public.push_subscriptions x where x.user_id = v_me order by x.updated_at desc offset 10);
  return jsonb_build_object('ok', true);
end;
$$;

create function public.remove_push_subscription(p_endpoint text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;

-- ---------- 3. למי לשלוח (רק ה-Edge Function, עם service_role) ----------
-- p_author = המשתמש שה-Edge Function אימתה מה-JWT שלו. מחזיר null אם אין מה לשלוח.
-- נמענים: כל מי שרשאי לקרוא את השיחה עכשיו (כמו private.chat_access), חוץ מהשולח.
--   שיחה אישית: המורה והתלמיד, כשהקשר ביניהם פעיל. צ'אט כיתה: בעל הקורס ותלמידי הכיתה הנוכחיים.
create function public.chat_push_targets(p_message_id uuid, p_author uuid)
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
  if not found then return null; end if;                     -- כבר נשלח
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
  where r.user_id is not null and r.user_id <> m.author_id;

  if t.kind = 'class' then select c.title into v_class_title from public.classes c where c.id = t.class_id; end if;
  return jsonb_build_object('thread_id', t.id, 'kind', t.kind, 'author_name', v_author_name,
                            'class_title', v_class_title, 'subs', v_subs);
end;
$$;

revoke all on function public.chat_push_targets(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chat_push_targets(uuid, uuid) to service_role;

insert into private.applied_migrations (version, name) values ('20261230000200', 'push_subscriptions');

commit;
