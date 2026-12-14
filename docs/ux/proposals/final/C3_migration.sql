-- =====================================================================
-- Migration: 20261214000400_class_post_groups   (C3, class board: one post to several classes, decision 3 / D26)
-- The teacher writes one board post and picks several of their classes; each class gets its own copy, linked by a
-- shared group_id, so the teacher can later edit or delete all the copies together.
--
-- Risk tier: R1. One new NULLABLE column on an existing table + new functions. Nothing existing is changed:
--   * public.class_posts gets `group_id uuid` (null = a post in one class, which is every post today). Adding a
--     nullable column with no default rewrites no row;
--   * create_class_post, update_class_post, set_class_post_flags, delete_class_post, list_class_posts, the comment
--     functions and delete_class are NOT altered and keep working exactly as now, also on a copy;
--   * the table still has no client privileges (all access through SECURITY DEFINER functions);
--   * comments stay per copy: students of one class never see another class's comments or students;
--   * nothing in TeacherApp's schemas is touched.
-- New functions (class owner only, all-or-nothing):
--   * create_class_post_multi(class ids, ...)  -> 2 to 15 distinct classes of the caller; one copy per class;
--   * update_class_post_group(group, ...)      -> same change on every copy that still exists;
--   * delete_class_post_group(group)           -> deletes every copy and its comments;
--   * post_group_classes(post)                 -> for the teacher: which classes hold copies of this post.
-- A lesson or an assignment attached to the post must fit every chosen class (same check as today, per class).
-- Prerequisite: 20261118000200 (class board). Not applied by this file.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261118000200') then
    raise exception 'Run 20261118000200_class_board.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261214000400') then
    raise exception 'Migration 20261214000400 already applied.';
  end if;
end $$;

alter table public.class_posts add column group_id uuid;
create index class_posts_group_idx on public.class_posts (group_id) where group_id is not null;
comment on column public.class_posts.group_id is 'Copies of one post published to several classes share this id (C3). null = single class.';

create function public.create_class_post_multi(
  p_class_ids uuid[], p_body text, p_pinned boolean default false, p_comments_mode text default 'off',
  p_lesson_id uuid default null, p_assignment_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_body text := btrim(coalesce(p_body, '')); v_ids uuid[]; v_class uuid; v_why text; v_group uuid := gen_random_uuid();
begin
  if not private.is_teacher() then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_class_ids, '{}')) x where x is not null;
  if v_ids is null or cardinality(v_ids) < 2 or cardinality(v_ids) > 15 or cardinality(v_ids) <> cardinality(p_class_ids) then
    return jsonb_build_object('ok', false, 'reason', 'bad_classes');
  end if;
  foreach v_class in array v_ids loop
    if not private.owns_class(v_class) then
      raise exception 'Class not found' using errcode = 'P0002';
    end if;
  end loop;
  if char_length(v_body) not between 1 and 4000 or p_comments_mode is null or p_comments_mode not in ('off', 'open', 'locked') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  foreach v_class in array v_ids loop
    v_why := private.check_post_links(v_class, p_lesson_id, p_assignment_id);
    if v_why is not null then
      return jsonb_build_object('ok', false, 'reason', v_why, 'class_id', v_class);
    end if;
  end loop;
  insert into public.class_posts (class_id, author_id, body, pinned, comments_mode, lesson_id, assignment_id, group_id)
  select c, (select auth.uid()), v_body, coalesce(p_pinned, false), p_comments_mode, p_lesson_id, p_assignment_id, v_group
  from unnest(v_ids) c;
  return jsonb_build_object('ok', true, 'group_id', v_group, 'count', cardinality(v_ids));
end $$;

create function public.update_class_post_group(
  p_group_id uuid, p_body text, p_pinned boolean, p_comments_mode text, p_lesson_id uuid, p_assignment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_body text := btrim(coalesce(p_body, '')); r record; v_why text; v_n int := 0;
begin
  -- lock the copies; every one must belong to the caller (a group is only ever created inside one teacher's classes)
  for r in select id, class_id from public.class_posts where group_id = p_group_id order by id for update loop
    if not private.is_teacher() or not private.owns_class(r.class_id) then
      raise exception 'Post not found' using errcode = 'P0002';
    end if;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Post not found' using errcode = 'P0002'; end if;
  if char_length(v_body) not between 1 and 4000 or p_comments_mode is null or p_comments_mode not in ('off', 'open', 'locked') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  for r in select class_id from public.class_posts where group_id = p_group_id loop
    v_why := private.check_post_links(r.class_id, p_lesson_id, p_assignment_id);
    if v_why is not null then return jsonb_build_object('ok', false, 'reason', v_why, 'class_id', r.class_id); end if;
  end loop;
  update public.class_posts
     set body = v_body, pinned = coalesce(p_pinned, false), comments_mode = p_comments_mode,
         lesson_id = p_lesson_id, assignment_id = p_assignment_id,
         edited_at = case when body is distinct from v_body then now() else edited_at end
   where group_id = p_group_id;
  return jsonb_build_object('ok', true, 'count', v_n);
end $$;

create function public.delete_class_post_group(p_group_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  for r in select id, class_id from public.class_posts where group_id = p_group_id order by id for update loop
    if not private.is_teacher() or not private.owns_class(r.class_id) then
      raise exception 'Post not found' using errcode = 'P0002';
    end if;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Post not found' using errcode = 'P0002'; end if;
  delete from public.class_post_comments where post_id in (select id from public.class_posts where group_id = p_group_id);
  delete from public.class_posts where group_id = p_group_id;
  return jsonb_build_object('ok', true, 'count', v_n);
end $$;

-- teacher only: the classes that hold a copy of this post (empty array for a single-class post)
create function public.post_group_classes(p_post_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_class uuid; v_group uuid;
begin
  select class_id, group_id into v_class, v_group from public.class_posts where id = p_post_id;
  if v_class is null or not private.is_teacher() or not private.owns_class(v_class) then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;
  if v_group is null then
    return jsonb_build_object('group_id', null, 'classes', '[]'::jsonb);
  end if;
  return jsonb_build_object('group_id', v_group, 'classes', coalesce((
    select jsonb_agg(jsonb_build_object('class_id', c.id, 'title', c.title, 'post_id', p.id) order by c.title)
    from public.class_posts p join public.classes c on c.id = p.class_id
    where p.group_id = v_group and private.owns_class(p.class_id)), '[]'::jsonb));
end $$;

revoke all on function public.create_class_post_multi(uuid[], text, boolean, text, uuid, uuid),
  public.update_class_post_group(uuid, text, boolean, text, uuid, uuid), public.delete_class_post_group(uuid),
  public.post_group_classes(uuid) from public, anon, authenticated;
grant execute on function public.create_class_post_multi(uuid[], text, boolean, text, uuid, uuid),
  public.update_class_post_group(uuid, text, boolean, text, uuid, uuid), public.delete_class_post_group(uuid),
  public.post_group_classes(uuid) to authenticated;

insert into private.applied_migrations (version, name) values ('20261214000400', 'class_post_groups');

commit;
