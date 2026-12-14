-- =====================================================================
-- Migration: 20261214000500_board_notifications   (C5, class board: optional notification on a new post, decision 4 / D26)
-- When the teacher publishes a board post and ticks "send a notification", every current student of that class gets
-- one notification for that post. The teacher decides per post; nothing is sent automatically.
--
-- Risk tier: R1. New table + new functions only. Nothing existing is changed:
--   * the existing public.notifications table (submissions and feedback), its two triggers, its views and its
--     constraints are NOT altered. Board notifications get their own small table, because the existing one requires
--     an assignment, a question and a submission on every row;
--   * create_class_post and the other board functions are NOT altered: the app calls notify_class_post right after a
--     post is created (or after create_class_post_multi, once per copy, if C3 is applied);
--   * post_id is ON DELETE CASCADE, so deleting a post or a class (existing functions) removes its notifications;
--   * nothing in TeacherApp's schemas is touched.
-- Access: RLS on. A student reads and marks as read only their own rows, and only while they are still in that class.
--   Rows are written only by notify_class_post (SECURITY DEFINER, class owner only). One notification per student
--   per post at most (unique key), so pressing "notify" twice sends nothing new.
-- Prerequisite: 20261118000200 (class board). Not applied by this file.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261118000200') then
    raise exception 'Run 20261118000200_class_board.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261214000500') then
    raise exception 'Migration 20261214000500 already applied.';
  end if;
end $$;

create table public.board_notifications (
  id            uuid primary key default gen_random_uuid(),
  recipient_id  uuid not null references public.profiles (id) on delete cascade,
  class_id      uuid not null references public.classes (id) on delete cascade,
  post_id       uuid not null references public.class_posts (id) on delete cascade,
  read_at       timestamptz,
  created_at    timestamptz not null default now(),
  unique (recipient_id, post_id)
);
create index board_notifications_recipient_idx on public.board_notifications (recipient_id, created_at desc);
create index board_notifications_post_idx on public.board_notifications (post_id);
comment on table public.board_notifications is 'C5: one row per student per board post the teacher chose to notify about.';

alter table public.board_notifications enable row level security;
revoke all on public.board_notifications from public, anon, authenticated;
grant select on public.board_notifications to authenticated;
grant update (read_at) on public.board_notifications to authenticated;

-- own helper (private.is_class_member is not granted to clients, and C5 does not change its grants)
create function private.in_class_now(p_class_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_students where class_id = p_class_id and student_id = (select auth.uid()));
$$;
revoke all on function private.in_class_now(uuid) from public, anon, authenticated;
grant execute on function private.in_class_now(uuid) to authenticated;

create policy "board_notifications: recipient reads own" on public.board_notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and private.in_class_now(class_id));
create policy "board_notifications: recipient marks own read" on public.board_notifications for update to authenticated
  using (recipient_id = (select auth.uid()) and private.in_class_now(class_id))
  with check (recipient_id = (select auth.uid()));

-- the class owner sends one notification per current student for this post; returns how many were new
create function public.notify_class_post(p_post_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_class uuid; v_n int;
begin
  select class_id into v_class from public.class_posts where id = p_post_id;
  if v_class is null or not private.is_teacher() or not private.owns_class(v_class) then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;
  insert into public.board_notifications (recipient_id, class_id, post_id)
  select cs.student_id, v_class, p_post_id from public.class_students cs where cs.class_id = v_class
  on conflict (recipient_id, post_id) do nothing;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'sent', v_n);
end $$;

-- the student's unread board notifications, with what the panel needs to show them
create function public.my_board_notifications(p_limit integer default 30)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]'::jsonb) from (
    select n.created_at, jsonb_build_object('id', n.id, 'post_id', n.post_id, 'class_id', n.class_id, 'class_title', c.title,
             'course_id', c.course_id, 'excerpt', left(p.body, 140), 'created_at', n.created_at, 'read_at', n.read_at) as j
    from public.board_notifications n
    join public.class_posts p on p.id = n.post_id
    join public.classes c on c.id = n.class_id
    where n.recipient_id = (select auth.uid()) and n.read_at is null
      and exists (select 1 from public.class_students cs where cs.class_id = n.class_id and cs.student_id = n.recipient_id)
    order by n.created_at desc
    limit greatest(1, least(coalesce(p_limit, 30), 100))) x;
$$;

revoke all on function public.notify_class_post(uuid), public.my_board_notifications(integer) from public, anon, authenticated;
grant execute on function public.notify_class_post(uuid), public.my_board_notifications(integer) to authenticated;

insert into private.applied_migrations (version, name) values ('20261214000500', 'board_notifications');

commit;
