-- =====================================================================
-- Migration: 20261214000200_class_layout   (C4, class page: order of the cards, decision 2 / D26)
-- The teacher drags the class page's cards into an order; the order is kept per class and the
-- students of that class see the same order.
--
-- Risk tier: R1. One new NULLABLE column on an existing table + one new function. Nothing else changes:
--   * public.classes gets `layout jsonb` (null = the app's default order). Adding a nullable column with no
--     default is a catalog-only change: no row is rewritten, existing rows keep layout = null;
--   * no existing function, policy, trigger or grant is altered. The functions that write classes
--     (create_class, set_class_join_approval, ta_link_group) name their columns and are unaffected;
--   * reading: classes already has a table-level SELECT grant for authenticated under the existing RLS
--     policies (owner reads, member reads), so the owner and the class's students can read the order and no
--     one else can. That is the intended audience (decision: "משפיע על התלמיד");
--   * writing: only through public.set_class_layout (SECURITY DEFINER), class owner only. The client has no
--     UPDATE privilege on classes, before or after;
--   * nothing in TeacherApp's schemas is touched.
-- Stored value: a JSON array of distinct card keys, e.g. ["board","assignments","progress"]. Allowed keys:
--   assignments, board, progress, links, files, students. Keys the array leaves out are shown after it, in the
--   app's default order, so a card added later needs no data change.
-- Prerequisite: 20261118000200 (class board: private.is_class_member / owns_class). Not applied by this file.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261118000200') then
    raise exception 'Run 20261118000200_class_board.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261214000200') then
    raise exception 'Migration 20261214000200 already applied.';
  end if;
end $$;

alter table public.classes add column layout jsonb;
alter table public.classes add constraint classes_layout_check
  check (layout is null or (jsonb_typeof(layout) = 'array' and jsonb_array_length(layout) <= 12));
comment on column public.classes.layout is 'Order of the class page cards (C4). null = default order.';

create function public.set_class_layout(p_class_id uuid, p_layout text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_allowed constant text[] := array['assignments','board','progress','links','files','students'];
begin
  if not private.is_teacher() or not private.owns_class(p_class_id) then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  -- null or empty array = back to the default order
  if p_layout is null or cardinality(p_layout) = 0 then
    update public.classes set layout = null where id = p_class_id;
    return jsonb_build_object('ok', true, 'layout', null);
  end if;
  if cardinality(p_layout) > cardinality(v_allowed)
     or array_position(p_layout, null) is not null
     or not (p_layout <@ v_allowed)
     or (select count(distinct x) from unnest(p_layout) x) <> cardinality(p_layout) then
    return jsonb_build_object('ok', false, 'reason', 'bad_layout');
  end if;
  update public.classes set layout = to_jsonb(p_layout) where id = p_class_id;
  return jsonb_build_object('ok', true, 'layout', to_jsonb(p_layout));
end $$;

revoke all on function public.set_class_layout(uuid, text[]) from public, anon, authenticated;
grant execute on function public.set_class_layout(uuid, text[]) to authenticated;

insert into private.applied_migrations (version, name) values ('20261214000200', 'class_layout');

commit;
