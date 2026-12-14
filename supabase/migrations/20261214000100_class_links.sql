-- =====================================================================
-- Migration: 20261214000100_class_links   (C1, class page: links card, decision 7)
-- A fixed list of links per class (e.g. the textbook site, a formula sheet, the class drive).
--
-- Risk tier: R0. New table + new functions only. Nothing existing is changed:
--   * no existing function, policy, trigger or table is altered;
--   * the FK to classes is ON DELETE CASCADE (like assignment_classes), so delete_class keeps working unchanged
--     and deleting a class also deletes its links;
--   * nothing in TeacherApp's schemas is touched.
-- Access (same model as the class board): RLS ON and NO client privileges on the table. Everything goes through
-- SECURITY DEFINER functions that re-check inside the database:
--   * add / edit / delete / reorder -> the class owner (a teacher who owns the class's course)
--   * read                          -> the class owner and members of THAT class
-- Only https:// addresses, title 1-120 chars, address up to 2000 chars, at most 30 links per class.
-- Prerequisite: 20261118000200 (class board: private.is_class_member). Not applied to any database by this file.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261118000200') then
    raise exception 'Run 20261118000200_class_board.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261214000100') then
    raise exception 'Migration 20261214000100 already applied.';
  end if;
end $$;

create table public.class_links (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  url         text not null check (char_length(url) <= 2000 and url ~ '^https://[^[:space:]/?#]+[^[:space:]]*$'),
  position    smallint not null check (position >= 0),
  created_by  uuid not null references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz
);
create index class_links_class_idx on public.class_links (class_id, position);

alter table public.class_links enable row level security;
revoke all on public.class_links from public, anon, authenticated;

-- shared input check: returns a reason or null
create or replace function private.check_class_link(p_title text, p_url text)
returns text language sql immutable set search_path = '' as $$
  select case
    when char_length(btrim(coalesce(p_title, ''))) not between 1 and 120 then 'bad_title'
    when p_url is null or char_length(p_url) > 2000 or p_url !~ '^https://[^[:space:]/?#]+[^[:space:]]*$' then 'bad_url'
  end
$$;

create or replace function public.list_class_links(p_class_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_teacher() and private.owns_class(p_class_id)) and not private.is_class_member(p_class_id) then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'url', l.url, 'position', l.position) order by l.position)
    from public.class_links l where l.class_id = p_class_id), '[]'::jsonb);
end $$;

create or replace function public.add_class_link(p_class_id uuid, p_title text, p_url text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_why text; v_id uuid; v_n int; v_url text := btrim(coalesce(p_url, ''));
begin
  if not private.is_teacher() or not private.owns_class(p_class_id) then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  perform 1 from public.classes where id = p_class_id for update;   -- serialises concurrent adds on one class
  v_why := private.check_class_link(p_title, v_url);
  if v_why is not null then return jsonb_build_object('ok', false, 'reason', v_why); end if;
  select count(*) into v_n from public.class_links where class_id = p_class_id;
  if v_n >= 30 then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  insert into public.class_links (class_id, title, url, position, created_by)
  values (p_class_id, btrim(p_title), v_url, v_n, (select auth.uid()))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'position', v_n);
end $$;

create or replace function public.update_class_link(p_link_id uuid, p_title text, p_url text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_class uuid; v_why text; v_url text := btrim(coalesce(p_url, ''));
begin
  select class_id into v_class from public.class_links where id = p_link_id for update;
  if v_class is null or not private.is_teacher() or not private.owns_class(v_class) then
    raise exception 'Link not found' using errcode = 'P0002';
  end if;
  v_why := private.check_class_link(p_title, v_url);
  if v_why is not null then return jsonb_build_object('ok', false, 'reason', v_why); end if;
  update public.class_links set title = btrim(p_title), url = v_url, updated_at = now() where id = p_link_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.delete_class_link(p_link_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_class uuid; v_pos smallint;
begin
  select class_id, position into v_class, v_pos from public.class_links where id = p_link_id;
  if v_class is null or not private.is_teacher() or not private.owns_class(v_class) then
    raise exception 'Link not found' using errcode = 'P0002';
  end if;
  perform 1 from public.classes where id = v_class for update;
  delete from public.class_links where id = p_link_id;
  update public.class_links set position = position - 1 where class_id = v_class and position > v_pos;
end $$;

-- New order = the full list of the class's link ids, in order (the drag-free, accessible "move up / down" sends this too).
create or replace function public.reorder_class_links(p_class_id uuid, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_have uuid[];
begin
  if not private.is_teacher() or not private.owns_class(p_class_id) then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  perform 1 from public.classes where id = p_class_id for update;
  select coalesce(array_agg(id order by id), '{}') into v_have from public.class_links where class_id = p_class_id;
  if p_ids is null or cardinality(p_ids) <> cardinality(v_have)
     or (select array_agg(x order by x) from unnest(p_ids) x) is distinct from v_have then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  update public.class_links l set position = o.ord - 1
    from unnest(p_ids) with ordinality as o(id, ord) where l.id = o.id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function private.check_class_link(text, text) from public, anon, authenticated;
revoke all on function
  public.list_class_links(uuid), public.add_class_link(uuid, text, text), public.update_class_link(uuid, text, text),
  public.delete_class_link(uuid), public.reorder_class_links(uuid, uuid[])
  from public, anon;
grant execute on function
  public.list_class_links(uuid), public.add_class_link(uuid, text, text), public.update_class_link(uuid, text, text),
  public.delete_class_link(uuid), public.reorder_class_links(uuid, uuid[])
  to authenticated;

insert into private.applied_migrations (version, name) values ('20261214000100', 'class_links');

commit;
