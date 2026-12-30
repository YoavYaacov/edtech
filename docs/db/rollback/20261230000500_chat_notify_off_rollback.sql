-- Rollback for M25 (20261230000500_chat_notify_off): restores chat_push_targets as in M23 and removes the mute objects.
-- Loses: which class chats users muted (they mute again).
begin;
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
drop function if exists public.set_chat_notify(uuid, boolean);
drop function if exists public.chat_notify_state(uuid);
drop table if exists public.chat_notify_off;
delete from private.applied_migrations where version = '20261230000500';
commit;
