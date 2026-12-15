-- =====================================================================
-- Migration: 20261215000300_chat   (M11, teacher-student chat: personal 1:1 chat + class chat)
-- Approved direction: UX_DECISIONS §1.16 ("תקשורת"), §1.17 (צ׳אט), §1.19 (retention). Yoav 15.12.2026: "קודם פרטיים, אז צ'אט".
--
--   * Personal chat: one conversation per teacher and student, while the student is the teacher's ACTIVE student
--     (teacher_students.status = 'active'). Works for class students and private students alike. No student-student chat
--     can exist: a personal conversation always has the teacher on one side.
--   * Class chat: one conversation per regular class (classes.kind = 'class'). Read and write: the class owner and the
--     CURRENT members only. A student who leaves the class loses access at once, history included; back in the class
--     within the retention period = access again. Personal pages (kind = 'personal') have no class chat.
--   * Names: full names only, never ids, phones, mails or identity numbers.
--   * Teacher tools (class chat): delete any message, pin, mute the chat (only the teacher writes), stop one student from
--     writing, see and clear reports. Students: delete their own message, report a message in a class chat.
--   * Retention: messages are kept until the end of the school year they were sent in (31 August) plus N months
--     (default 12, per teacher, 1-60, changeable with set_chat_retention). Expired messages are hidden at once by every
--     read function, and removed by chat_purge_expired() (the teacher's chat screen calls it). A deleted message is shown
--     as "deleted" and its text is removed 30 days later by the same purge.
--   * Plain text, up to 2000 characters. At most 5 messages per person per conversation in 10 seconds.
--   * No Realtime: the app polls chat_feed while a conversation is open.
--
-- Risk tier: R1. New tables and new functions only. Nothing existing is changed: no existing table, column, function,
--   policy or trigger is altered, and nothing in TeacherApp's schemas is touched. classes / profiles rows that are deleted
--   take their conversations with them (ON DELETE CASCADE), so the existing delete functions keep working.
-- Access: RLS on, no client privileges on the tables. Every read and write goes through SECURITY DEFINER functions that
--   re-check access inside the database (private.chat_access).
-- Prerequisite: 20261215000200 (personal class, M12). Not applied by this file.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261215000200') then
    raise exception 'Run 20261215000200_personal_class.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261215000300') then
    raise exception 'Migration 20261215000300 already applied.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. tables
-- ---------------------------------------------------------------------
create table public.chat_threads (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('direct', 'class')),
  teacher_id       uuid not null references public.profiles (id) on delete cascade,
  student_id       uuid references public.profiles (id) on delete cascade,
  class_id         uuid references public.classes (id) on delete cascade,
  muted            boolean not null default false,
  created_at       timestamptz not null default now(),
  last_message_at  timestamptz,
  constraint chat_threads_shape check (
    (kind = 'direct' and student_id is not null and class_id is null and not muted)
    or (kind = 'class' and class_id is not null and student_id is null))
);
create unique index chat_threads_one_direct on public.chat_threads (teacher_id, student_id) where kind = 'direct';
create unique index chat_threads_one_per_class on public.chat_threads (class_id) where kind = 'class';
create index chat_threads_student_idx on public.chat_threads (student_id) where kind = 'direct';
comment on table public.chat_threads is 'M11: one personal conversation per teacher+student, one conversation per regular class.';

create table public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references public.chat_threads (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  pinned      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles (id) on delete set null
);
create index chat_messages_thread_idx on public.chat_messages (thread_id, created_at desc);
create index chat_messages_updated_idx on public.chat_messages (thread_id, updated_at);
create index chat_messages_author_idx on public.chat_messages (author_id, created_at desc);
comment on table public.chat_messages is 'M11: chat messages. updated_at moves on delete / pin / report so polling clients see the change.';

create table public.chat_reads (
  thread_id     uuid not null references public.chat_threads (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  last_read_at  timestamptz not null default now(),
  primary key (thread_id, user_id)
);
create index chat_reads_user_idx on public.chat_reads (user_id);

create table public.chat_write_blocks (
  thread_id   uuid not null references public.chat_threads (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (thread_id, student_id)
);

create table public.chat_reports (
  message_id   uuid not null references public.chat_messages (id) on delete cascade,
  reporter_id  uuid not null references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  handled_at   timestamptz,
  primary key (message_id, reporter_id)
);

create table public.chat_settings (
  teacher_id        uuid primary key references public.profiles (id) on delete cascade,
  retention_months  smallint not null default 12 check (retention_months between 1 and 60),
  updated_at        timestamptz not null default now()
);
comment on table public.chat_settings is 'M11: per teacher. Messages live until 31 August of their school year + retention_months.';

alter table public.chat_threads      enable row level security;
alter table public.chat_messages     enable row level security;
alter table public.chat_reads        enable row level security;
alter table public.chat_write_blocks enable row level security;
alter table public.chat_reports      enable row level security;
alter table public.chat_settings     enable row level security;
revoke all on public.chat_threads, public.chat_messages, public.chat_reads, public.chat_write_blocks,
  public.chat_reports, public.chat_settings from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. helpers (private, not granted to clients)
-- ---------------------------------------------------------------------
-- 'teacher' | 'student' | null: what the caller may do in this conversation, by CURRENT relations only.
create function private.chat_access(p_thread_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when t.kind = 'direct' and t.teacher_id = (select auth.uid()) and exists (select 1 from public.teacher_students ts
           where ts.teacher_id = t.teacher_id and ts.student_id = t.student_id and ts.status = 'active') then 'teacher'
    when t.kind = 'direct' and t.student_id = (select auth.uid()) and exists (select 1 from public.teacher_students ts
           where ts.teacher_id = t.teacher_id and ts.student_id = t.student_id and ts.status = 'active') then 'student'
    when t.kind = 'class' and exists (select 1 from public.classes c join public.courses co on co.id = c.course_id
           where c.id = t.class_id and c.kind = 'class' and co.owner_id = (select auth.uid())) then 'teacher'
    when t.kind = 'class' and exists (select 1 from public.class_students cs join public.classes c on c.id = cs.class_id
           where cs.class_id = t.class_id and c.kind = 'class' and cs.student_id = (select auth.uid())) then 'student'
  end
  from public.chat_threads t where t.id = p_thread_id
$$;

-- messages created before this moment are expired: the 1 September (Israel time) that opened the school year whose end
-- (31 August) plus p_months has passed. Example: months 12, today 15.12.2026 -> 1.9.2025.
create function private.chat_cutoff(p_months integer) returns timestamptz
language sql stable set search_path = '' as $$
  select make_timestamptz(extract(year from x)::int - case when extract(month from x) < 9 then 1 else 0 end, 9, 1, 0, 0, 0, 'Asia/Jerusalem')
  from (select (now() - make_interval(months => greatest(1, least(coalesce(p_months, 12), 60)))) at time zone 'Asia/Jerusalem' as x) s
$$;

create function private.chat_months(p_teacher_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select retention_months from public.chat_settings where teacher_id = p_teacher_id), 12)::int
$$;

create function private.chat_message_json(m public.chat_messages, p_role text, p_teacher_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id,
    'body', case when m.deleted_at is null then m.body end,
    'deleted', m.deleted_at is not null,
    'author_name', private.person_name(m.author_id, true),
    'author_id', case when p_role = 'teacher' then m.author_id end,
    'mine', m.author_id = (select auth.uid()),
    'from_teacher', m.author_id = p_teacher_id,
    'pinned', m.pinned and m.deleted_at is null,
    'created_at', m.created_at,
    'updated_at', m.updated_at,
    'reports', case when p_role = 'teacher' then
      (select count(*) from public.chat_reports r where r.message_id = m.id and r.handled_at is null)::int end,
    'reported', case when p_role = 'student' then
      exists (select 1 from public.chat_reports r where r.message_id = m.id and r.reporter_id = (select auth.uid())) end)
$$;

revoke all on function private.chat_access(uuid), private.chat_cutoff(integer), private.chat_months(uuid),
  private.chat_message_json(public.chat_messages, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. conversations list and opening a conversation
-- ---------------------------------------------------------------------
-- Every conversation the caller may have now (also ones with no message yet), newest activity first.
-- teacher: own regular classes + active students. student: own regular classes + active teachers.
create function public.my_chats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); v_teacher boolean := private.is_teacher(); v_out jsonb;
begin
  if v_me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  with cand as (
    select 'class'::text as kind, c.id as class_id, null::uuid as person_id, co.owner_id as teacher_id, null::uuid as student_id,
           c.title, co.title as course_title
      from public.classes c join public.courses co on co.id = c.course_id
     where v_teacher and co.owner_id = v_me and c.kind = 'class'
    union all
    select 'direct', null, ts.student_id, v_me, ts.student_id, private.person_name(ts.student_id, true), null
      from public.teacher_students ts where v_teacher and ts.teacher_id = v_me and ts.status = 'active'
    union all
    select 'class', c.id, null, co.owner_id, null, c.title, co.title
      from public.class_students cs join public.classes c on c.id = cs.class_id join public.courses co on co.id = c.course_id
     where not v_teacher and cs.student_id = v_me and c.kind = 'class'
    union all
    select 'direct', null, ts.teacher_id, ts.teacher_id, v_me, private.person_name(ts.teacher_id, true), null
      from public.teacher_students ts where not v_teacher and ts.student_id = v_me and ts.status = 'active'
  ), th as (
    select cand.*, t.id as thread_id, coalesce(t.muted, false) as muted, r.last_read_at,
           private.chat_cutoff(private.chat_months(cand.teacher_id)) as cutoff
      from cand
      left join public.chat_threads t on (cand.kind = 'class' and t.kind = 'class' and t.class_id = cand.class_id)
        or (cand.kind = 'direct' and t.kind = 'direct' and t.teacher_id = cand.teacher_id and t.student_id = cand.student_id)
      left join public.chat_reads r on r.thread_id = t.id and r.user_id = v_me
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', x.kind, 'thread_id', x.thread_id, 'class_id', x.class_id, 'person_id', x.person_id,
           'title', x.title, 'course_title', x.course_title, 'muted', x.muted,
           'last_body', left(x.last_body, 140), 'last_at', x.last_at, 'last_mine', x.last_mine, 'unread', x.unread)
         order by x.last_at desc nulls last, x.kind, x.title), '[]'::jsonb)
    into v_out
    from (
      select th.*, lm.body as last_body, lm.created_at as last_at, lm.author_id = v_me as last_mine,
             case when th.thread_id is null then 0 else (
               select count(*) from public.chat_messages m
                where m.thread_id = th.thread_id and m.author_id <> v_me and m.deleted_at is null
                  and m.created_at >= th.cutoff and m.created_at > coalesce(th.last_read_at, '-infinity'::timestamptz))::int end as unread
        from th
        left join lateral (
          select m.body, m.created_at, m.author_id from public.chat_messages m
           where m.thread_id = th.thread_id and m.deleted_at is null and m.created_at >= th.cutoff
           order by m.created_at desc limit 1) lm on true
    ) x;
  return v_out;
end $$;

-- the total of unread messages, for the badge on the chat icon
create function public.my_chat_unread() returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((x ->> 'unread')::int), 0)::int from jsonb_array_elements(public.my_chats()) x
$$;

-- find or start a conversation. p_kind 'direct': p_target is the other person (a student for a teacher, a teacher for a
-- student). p_kind 'class': p_target is a regular class the caller owns or is a member of.
create function public.open_chat(p_kind text, p_target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); v_teacher uuid; v_student uuid; v_id uuid;
begin
  if v_me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_kind = 'direct' then
    if private.is_teacher() and private.teaches(p_target) then v_teacher := v_me; v_student := p_target;
    elsif not private.is_teacher() and private.is_my_teacher(p_target) then v_teacher := p_target; v_student := v_me;
    else return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    insert into public.chat_threads (kind, teacher_id, student_id) values ('direct', v_teacher, v_student)
      on conflict (teacher_id, student_id) where kind = 'direct' do nothing;
    select id into v_id from public.chat_threads where kind = 'direct' and teacher_id = v_teacher and student_id = v_student;
  elsif p_kind = 'class' then
    select co.owner_id into v_teacher from public.classes c join public.courses co on co.id = c.course_id
     where c.id = p_target and c.kind = 'class'
       and (co.owner_id = v_me or exists (select 1 from public.class_students cs where cs.class_id = c.id and cs.student_id = v_me));
    if v_teacher is null then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    insert into public.chat_threads (kind, teacher_id, class_id) values ('class', v_teacher, p_target)
      on conflict (class_id) where kind = 'class' do nothing;
    select id into v_id from public.chat_threads where kind = 'class' and class_id = p_target;
  else
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  return jsonb_build_object('ok', true, 'thread_id', v_id);
end $$;

-- header of an open conversation
create function public.chat_thread_info(p_thread_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.chat_access(p_thread_id); t public.chat_threads; v_title text; v_course text; v_members int;
begin
  if v_role is null then raise exception 'Chat not found' using errcode = 'P0002'; end if;
  select * into t from public.chat_threads where id = p_thread_id;
  if t.kind = 'class' then
    select c.title, co.title, (select count(*) from public.class_students cs where cs.class_id = c.id)
      into v_title, v_course, v_members from public.classes c join public.courses co on co.id = c.course_id where c.id = t.class_id;
  else
    v_title := private.person_name(case when v_role = 'teacher' then t.student_id else t.teacher_id end, true);
  end if;
  return jsonb_build_object('ok', true, 'kind', t.kind, 'role', v_role, 'title', v_title, 'course_title', v_course,
    'class_id', t.class_id, 'person_id', case when t.kind = 'direct' then case when v_role = 'teacher' then t.student_id else t.teacher_id end end,
    'members', v_members, 'muted', t.muted, 'retention_months', private.chat_months(t.teacher_id),
    'blocked', case when v_role = 'teacher' and t.kind = 'class' then coalesce((
       select jsonb_agg(jsonb_build_object('id', b.student_id, 'name', private.person_name(b.student_id, true)) order by b.created_at)
         from public.chat_write_blocks b where b.thread_id = t.id
          and exists (select 1 from public.class_students cs where cs.class_id = t.class_id and cs.student_id = b.student_id)), '[]'::jsonb) end);
end $$;

-- ---------------------------------------------------------------------
-- 4. messages
-- ---------------------------------------------------------------------
-- p_since null: the newest p_limit messages (older than p_before, when given) + has_more.
-- p_since set: every message created or changed after p_since (for polling; the client keeps a small overlap).
create function public.chat_feed(p_thread_id uuid, p_since timestamptz default null, p_before timestamptz default null,
                                 p_limit integer default 60) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.chat_access(p_thread_id); t public.chat_threads; v_cut timestamptz; v_lim int;
        v_msgs jsonb; v_more boolean := false; v_blocked boolean := false;
begin
  if v_role is null then raise exception 'Chat not found' using errcode = 'P0002'; end if;
  select * into t from public.chat_threads where id = p_thread_id;
  v_cut := private.chat_cutoff(private.chat_months(t.teacher_id));
  v_lim := greatest(1, least(coalesce(p_limit, 60), 200));
  if p_since is not null then
    select coalesce(jsonb_agg(private.chat_message_json(m, v_role, t.teacher_id) order by m.created_at, m.id), '[]'::jsonb) into v_msgs
      from public.chat_messages m where m.id in (select x.id from public.chat_messages x where x.thread_id = p_thread_id
             and x.updated_at > p_since and x.created_at >= v_cut order by x.updated_at limit 500);
  else
    select coalesce(jsonb_agg(private.chat_message_json(m, v_role, t.teacher_id) order by m.created_at, m.id), '[]'::jsonb) into v_msgs
      from public.chat_messages m where m.id in (select x.id from public.chat_messages x where x.thread_id = p_thread_id
             and x.created_at >= v_cut and x.created_at < coalesce(p_before, 'infinity'::timestamptz)
             order by x.created_at desc, x.id desc limit v_lim);
    select exists (select 1 from public.chat_messages m where m.thread_id = p_thread_id and m.created_at >= v_cut
                     and m.created_at < coalesce((select min((e ->> 'created_at')::timestamptz) from jsonb_array_elements(v_msgs) e), 'infinity'::timestamptz))
      into v_more;
  end if;
  if v_role = 'student' and t.kind = 'class' then
    v_blocked := exists (select 1 from public.chat_write_blocks b where b.thread_id = t.id and b.student_id = (select auth.uid()));
  end if;
  return jsonb_build_object('ok', true, 'role', v_role, 'kind', t.kind, 'muted', t.muted, 'blocked', v_blocked,
    'can_write', v_role = 'teacher' or not (t.muted or v_blocked), 'now', now(), 'messages', v_msgs, 'has_more', v_more,
    'pinned', coalesce((select jsonb_agg(private.chat_message_json(m, v_role, t.teacher_id) order by m.created_at)
       from public.chat_messages m where m.thread_id = t.id and m.pinned and m.deleted_at is null and m.created_at >= v_cut), '[]'::jsonb));
end $$;

create function public.send_chat_message(p_thread_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text := private.chat_access(p_thread_id); v_me uuid := (select auth.uid()); t public.chat_threads;
        v_body text := btrim(coalesce(p_body, '')); v_id uuid; v_at timestamptz;
begin
  if v_role is null then raise exception 'Chat not found' using errcode = 'P0002'; end if;
  select * into t from public.chat_threads where id = p_thread_id for update;
  if char_length(v_body) not between 1 and 2000 then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
  if v_role = 'student' and t.kind = 'class' then
    if t.muted then return jsonb_build_object('ok', false, 'reason', 'muted'); end if;
    if exists (select 1 from public.chat_write_blocks b where b.thread_id = t.id and b.student_id = v_me) then
      return jsonb_build_object('ok', false, 'reason', 'blocked');
    end if;
  end if;
  if (select count(*) from public.chat_messages m where m.thread_id = t.id and m.author_id = v_me
        and m.created_at > now() - interval '10 seconds') >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  insert into public.chat_messages (thread_id, author_id, body) values (t.id, v_me, v_body) returning id, created_at into v_id, v_at;
  update public.chat_threads set last_message_at = v_at where id = t.id;
  insert into public.chat_reads (thread_id, user_id, last_read_at) values (t.id, v_me, v_at)
    on conflict (thread_id, user_id) do update set last_read_at = greatest(public.chat_reads.last_read_at, excluded.last_read_at);
  return jsonb_build_object('ok', true, 'id', v_id, 'created_at', v_at);
end $$;

create function public.mark_chat_read(p_thread_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.chat_access(p_thread_id) is null then raise exception 'Chat not found' using errcode = 'P0002'; end if;
  insert into public.chat_reads (thread_id, user_id, last_read_at) values (p_thread_id, (select auth.uid()), now())
    on conflict (thread_id, user_id) do update set last_read_at = greatest(public.chat_reads.last_read_at, excluded.last_read_at);
end $$;

-- the teacher deletes any message; a student deletes only their own
create function public.delete_chat_message(p_message_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages; v_role text;
begin
  select * into m from public.chat_messages where id = p_message_id for update;
  v_role := case when m.id is null then null else private.chat_access(m.thread_id) end;
  if v_role is null or (v_role = 'student' and m.author_id <> (select auth.uid())) then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  if m.deleted_at is null then
    update public.chat_messages set deleted_at = now(), deleted_by = (select auth.uid()), pinned = false, updated_at = now()
     where id = m.id;
    update public.chat_reports set handled_at = coalesce(handled_at, now()) where message_id = m.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- 5. teacher tools and reports
-- ---------------------------------------------------------------------
create function public.set_chat_message_pinned(p_message_id uuid, p_pinned boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  select * into m from public.chat_messages where id = p_message_id for update;
  if m.id is null or private.chat_access(m.thread_id) is distinct from 'teacher' then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  if m.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'deleted'); end if;
  update public.chat_messages set pinned = coalesce(p_pinned, false), updated_at = now() where id = m.id;
  return jsonb_build_object('ok', true);
end $$;

-- class chat: when muted, only the teacher writes
create function public.set_chat_muted(p_thread_id uuid, p_muted boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if private.chat_access(p_thread_id) is distinct from 'teacher' then raise exception 'Chat not found' using errcode = 'P0002'; end if;
  if (select kind from public.chat_threads where id = p_thread_id) <> 'class' then
    return jsonb_build_object('ok', false, 'reason', 'not_class');
  end if;
  update public.chat_threads set muted = coalesce(p_muted, false) where id = p_thread_id;
  return jsonb_build_object('ok', true);
end $$;

-- class chat: stop (or allow again) one student from writing; reading stays
create function public.set_chat_write_block(p_thread_id uuid, p_student_id uuid, p_blocked boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.chat_threads;
begin
  if private.chat_access(p_thread_id) is distinct from 'teacher' then raise exception 'Chat not found' using errcode = 'P0002'; end if;
  select * into t from public.chat_threads where id = p_thread_id;
  if t.kind <> 'class' then return jsonb_build_object('ok', false, 'reason', 'not_class'); end if;
  if coalesce(p_blocked, false) then
    if not exists (select 1 from public.class_students cs where cs.class_id = t.class_id and cs.student_id = p_student_id) then
      return jsonb_build_object('ok', false, 'reason', 'not_member');
    end if;
    insert into public.chat_write_blocks (thread_id, student_id) values (t.id, p_student_id) on conflict do nothing;
  else
    delete from public.chat_write_blocks where thread_id = t.id and student_id = p_student_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- a student reports a message of someone else in a class chat; only the teacher sees reports (never who reported)
create function public.report_chat_message(p_message_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  select * into m from public.chat_messages where id = p_message_id for update;
  if m.id is null or private.chat_access(m.thread_id) is distinct from 'student' then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  if (select kind from public.chat_threads where id = m.thread_id) <> 'class' or m.author_id = (select auth.uid())
     or m.deleted_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'not_allowed');
  end if;
  insert into public.chat_reports (message_id, reporter_id) values (m.id, (select auth.uid())) on conflict do nothing;
  update public.chat_messages set updated_at = now() where id = m.id;
  return jsonb_build_object('ok', true);
end $$;

-- the teacher looked at the reports on a message and keeps it
create function public.dismiss_chat_reports(p_message_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages;
begin
  select * into m from public.chat_messages where id = p_message_id for update;
  if m.id is null or private.chat_access(m.thread_id) is distinct from 'teacher' then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  update public.chat_reports set handled_at = now() where message_id = m.id and handled_at is null;
  update public.chat_messages set updated_at = now() where id = m.id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- 6. retention
-- ---------------------------------------------------------------------
create function public.get_chat_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_teacher() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('ok', true, 'retention_months', private.chat_months((select auth.uid())),
    'cutoff', private.chat_cutoff(private.chat_months((select auth.uid()))));
end $$;

create function public.set_chat_retention(p_months integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_teacher() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_months is null or p_months not between 1 and 60 then return jsonb_build_object('ok', false, 'reason', 'invalid_input'); end if;
  insert into public.chat_settings (teacher_id, retention_months) values ((select auth.uid()), p_months)
    on conflict (teacher_id) do update set retention_months = excluded.retention_months, updated_at = now();
  return jsonb_build_object('ok', true, 'retention_months', p_months);
end $$;

-- removes the caller's expired messages, and the text of messages deleted more than 30 days ago. Teacher only;
-- reads already hide expired messages, so running it late changes nothing a user sees.
create function public.chat_purge_expired() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); v_cut timestamptz; v_n int; v_d int;
begin
  if not private.is_teacher() then raise exception 'Not allowed' using errcode = '42501'; end if;
  v_cut := private.chat_cutoff(private.chat_months(v_me));
  delete from public.chat_messages m using public.chat_threads t
   where t.id = m.thread_id and t.teacher_id = v_me
     and (m.created_at < v_cut or m.deleted_at < now() - interval '30 days');
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'removed', v_n);
end $$;

-- ---------------------------------------------------------------------
-- 7. grants
-- ---------------------------------------------------------------------
revoke all on function public.my_chats(), public.my_chat_unread(), public.open_chat(text, uuid), public.chat_thread_info(uuid),
  public.chat_feed(uuid, timestamptz, timestamptz, integer), public.send_chat_message(uuid, text), public.mark_chat_read(uuid),
  public.delete_chat_message(uuid), public.set_chat_message_pinned(uuid, boolean), public.set_chat_muted(uuid, boolean),
  public.set_chat_write_block(uuid, uuid, boolean), public.report_chat_message(uuid), public.dismiss_chat_reports(uuid),
  public.get_chat_settings(), public.set_chat_retention(integer), public.chat_purge_expired()
  from public, anon;
grant execute on function public.my_chats(), public.my_chat_unread(), public.open_chat(text, uuid), public.chat_thread_info(uuid),
  public.chat_feed(uuid, timestamptz, timestamptz, integer), public.send_chat_message(uuid, text), public.mark_chat_read(uuid),
  public.delete_chat_message(uuid), public.set_chat_message_pinned(uuid, boolean), public.set_chat_muted(uuid, boolean),
  public.set_chat_write_block(uuid, uuid, boolean), public.report_chat_message(uuid), public.dismiss_chat_reports(uuid),
  public.get_chat_settings(), public.set_chat_retention(integer), public.chat_purge_expired()
  to authenticated;

insert into private.applied_migrations (version, name) values ('20261215000300', 'chat');

commit;
