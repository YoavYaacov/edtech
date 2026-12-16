-- =====================================================================
-- Migration: 20261216000100_question_import_batches   (M14, question import from hevanti-questions v1 files)
-- Asked for: Yoav 16.12.2026 ("ייבוא קובצי שאלות ישירות למאגר", without Claude, without any AI model).
--
--   * One import run = one batch (question_import_batches). Its id is made by the browser before the first write, so a
--     second click or a retry of the same run reuses it.
--   * import_question_item saves ONE question (with its parts) in one transaction, through the existing
--     public.save_question (SECURITY INVOKER: the teacher's own RLS on questions applies, exactly as in the editor) and
--     public.save_question_parts. The pair (batch, file sha256 + ref) is recorded in question_import_items; calling it
--     again for the same pair returns the question that already exists and writes nothing (no double import).
--   * Imported questions are always drafts (status 'draft'). Topics must belong to the question's course.
--   * undo_question_import_batch archives (status 'archived') the batch's questions that are NOT used in any assignment.
--     Questions used in an assignment are left as they are and listed in the report. Nothing is deleted.
--     restore_question_import_batch brings back (as drafts) the questions that the undo archived.
--
-- Risk tier: R1. New tables and new functions only. No existing table, column, function, policy or trigger is altered,
--   nothing in TeacherApp's schemas is touched.
-- Access: every new function is SECURITY INVOKER: it runs as the teacher, so RLS decides on every row it reads or writes
--   (questions, topics, assignment_questions and the two new tables). The new tables have RLS on with owner-only policies.
-- Prerequisite: 20261215000300 (chat, the last applied migration) and 20261215000100 (question parts). Not applied here.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261215000300') then
    raise exception 'Run 20261215000300_chat.sql first.';
  end if;
  if not exists (select 1 from private.applied_migrations where version = '20261215000100') then
    raise exception 'Run 20261215000100_question_parts.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261216000100') then
    raise exception 'Migration 20261216000100 already applied.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. tables
-- ---------------------------------------------------------------------
create table public.question_import_batches (
  id             uuid primary key,                                    -- made by the client (idempotency key of the run)
  owner_id       uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  label          text not null default '' check (char_length(label) <= 200),
  files          jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 50),
  planned_count  integer not null default 0 check (planned_count between 0 and 3000),
  status         text not null default 'importing' check (status in ('importing', 'done', 'undone')),
  created_at     timestamptz not null default now(),
  finished_at    timestamptz,
  undone_at      timestamptz,
  undo_report    jsonb
);
create index question_import_batches_owner_idx on public.question_import_batches (owner_id, created_at desc);

create table public.question_import_items (
  batch_id     uuid not null references public.question_import_batches(id) on delete cascade,
  item_key     text not null check (char_length(item_key) between 1 and 200),       -- file sha256 + ':' + ref
  owner_id     uuid not null default auth.uid(),
  question_id  uuid not null unique references public.questions(id) on delete restrict,
  file_sha256  text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  ref          text not null check (ref ~ '^[A-Za-z0-9_-]{1,40}$'),
  created_at   timestamptz not null default now(),
  primary key (batch_id, item_key)
);
create index question_import_items_owner_file_idx on public.question_import_items (owner_id, file_sha256);

alter table public.question_import_batches enable row level security;
alter table public.question_import_items enable row level security;

create policy "question_import_batches: owner reads" on public.question_import_batches for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "question_import_batches: teacher creates own" on public.question_import_batches for insert to authenticated
  with check (owner_id = (select auth.uid()) and private.is_teacher());
create policy "question_import_batches: owner updates" on public.question_import_batches for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy "question_import_items: owner reads" on public.question_import_items for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "question_import_items: owner records own question" on public.question_import_items for insert to authenticated
  with check (owner_id = (select auth.uid())
    and exists (select 1 from public.question_import_batches b where b.id = batch_id and b.owner_id = (select auth.uid()))
    and private.owns_question(question_id));

revoke all on public.question_import_batches, public.question_import_items from public, anon, authenticated;
grant select, insert (id, label, files, planned_count) on public.question_import_batches to authenticated;
grant update (status, finished_at, undone_at, undo_report) on public.question_import_batches to authenticated;
grant select, insert (batch_id, item_key, question_id, file_sha256, ref) on public.question_import_items to authenticated;

-- ---------------------------------------------------------------------
-- 2. functions (all SECURITY INVOKER)
-- ---------------------------------------------------------------------

-- What import_question_item returns for a question of the batch (new or already there).
create function private.import_item_result(p_question_id uuid, p_existing boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'ok', true, 'question_id', p_question_id, 'existing', p_existing,
    'part_ids', coalesce((select jsonb_agg(qp.id order by qp.position) from public.question_parts qp where qp.question_id = p_question_id), '[]'::jsonb),
    'images', (select count(*) from public.question_images i where i.question_id = p_question_id),
    'part_images', coalesce((select jsonb_agg((select count(*) from public.question_part_images pi where pi.part_id = qp.id) order by qp.position)
                             from public.question_parts qp where qp.question_id = p_question_id), '[]'::jsonb));
$$;

-- Opens a batch (or returns the one with this id). p_files: [{name, sha256, course_id, questions}] for the record.
create function public.start_question_import_batch(p_batch_id uuid, p_label text, p_files jsonb, p_planned integer)
returns jsonb language plpgsql set search_path = '' as $$
declare v_status text;
begin
  if (select auth.uid()) is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_batch_id is null or p_files is null or jsonb_typeof(p_files) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'bad_input');
  end if;
  insert into public.question_import_batches (id, label, files, planned_count)
  values (p_batch_id, left(coalesce(p_label, ''), 200), p_files, greatest(0, least(coalesce(p_planned, 0), 3000)))
  on conflict (id) do nothing;
  select status into v_status from public.question_import_batches where id = p_batch_id;   -- RLS: own batch only
  if v_status is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'status', v_status);
end;
$$;

-- Saves one question of the batch. p_question: the save_question payload (course_id, title, body_md, question_type,
-- programming_language, is_language_neutral, starter_code, difficulty, source_*, tags, topic_ids, hints, solution,
-- teacher_notes). p_parts: the save_question_parts list (no ids) or [] / null.
create function public.import_question_item(p_batch_id uuid, p_file_sha256 text, p_ref text, p_question jsonb, p_parts jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_status text; v_key text; v_qid uuid; v_course uuid; v_res jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_file_sha256 is null or p_file_sha256 !~ '^[0-9a-f]{64}$' or p_ref is null or p_ref !~ '^[A-Za-z0-9_-]{1,40}$'
     or p_question is null or jsonb_typeof(p_question) <> 'object'
     or (p_parts is not null and jsonb_typeof(p_parts) not in ('array', 'null')) then
    return jsonb_build_object('ok', false, 'reason', 'bad_input');
  end if;

  -- one writer per batch at a time: a double click waits here and then finds the first call's question
  select status into v_status from public.question_import_batches where id = p_batch_id and owner_id = v_uid for update;
  if v_status is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_status <> 'importing' then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;

  v_key := p_file_sha256 || ':' || p_ref;
  select question_id into v_qid from public.question_import_items where batch_id = p_batch_id and item_key = v_key;
  if v_qid is not null then return private.import_item_result(v_qid, true); end if;

  v_course := nullif(p_question ->> 'course_id', '')::uuid;
  if v_course is null then return jsonb_build_object('ok', false, 'reason', 'bad_input'); end if;
  -- every topic must be a topic of that course (RLS: only the teacher's own courses' topics are visible)
  if jsonb_typeof(coalesce(p_question -> 'topic_ids', '[]'::jsonb)) <> 'array'
     or exists (select 1 from jsonb_array_elements_text(coalesce(p_question -> 'topic_ids', '[]'::jsonb)) t
                where not exists (select 1 from public.topics tp where tp.id = t::uuid and tp.course_id = v_course)) then
    return jsonb_build_object('ok', false, 'reason', 'bad_topic');
  end if;
  if p_parts is not null and jsonb_typeof(p_parts) = 'array'
     and exists (select 1 from jsonb_array_elements(p_parts) e where jsonb_typeof(e) <> 'object' or nullif(e ->> 'id', '') is not null) then
    return jsonb_build_object('ok', false, 'reason', 'bad_input');
  end if;

  -- the editor's own save path; an imported question is always a new draft
  v_qid := public.save_question((p_question - 'id' - 'status') || jsonb_build_object('status', 'draft'));

  if p_parts is not null and jsonb_typeof(p_parts) = 'array' and jsonb_array_length(p_parts) > 0 then
    v_res := public.save_question_parts(v_qid, p_parts);
    if not coalesce((v_res ->> 'ok')::boolean, false) then
      raise exception 'Parts refused: %', coalesce(v_res ->> 'reason', 'unknown') using errcode = '22023';   -- the question is rolled back too
    end if;
  end if;

  insert into public.question_import_items (batch_id, item_key, question_id, file_sha256, ref)   -- owner_id: default auth.uid()
  values (p_batch_id, v_key, v_qid, p_file_sha256, p_ref);
  return private.import_item_result(v_qid, false);
end;
$$;

-- Marks the run as finished (idempotent).
create function public.finish_question_import_batch(p_batch_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare v_status text;
begin
  update public.question_import_batches set status = 'done', finished_at = now()
  where id = p_batch_id and owner_id = (select auth.uid()) and status = 'importing';
  select status into v_status from public.question_import_batches where id = p_batch_id;
  if v_status is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'status', v_status,
    'count', (select count(*) from public.question_import_items where batch_id = p_batch_id));
end;
$$;

-- Controlled undo: archives the batch's questions that no assignment uses. Nothing is deleted. Idempotent.
create function public.undo_question_import_batch(p_batch_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_status text; r record;
  v_archived jsonb := '[]'; v_in_use jsonb := '[]'; v_already jsonb := '[]'; v_report jsonb;
begin
  select status, undo_report into v_status, v_report from public.question_import_batches
  where id = p_batch_id and owner_id = (select auth.uid()) for update;
  if v_status is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_status = 'undone' then return jsonb_build_object('ok', true, 'already', true) || coalesce(v_report, '{}'::jsonb); end if;

  for r in select i.question_id, q.status from public.question_import_items i
           join public.questions q on q.id = i.question_id
           where i.batch_id = p_batch_id order by i.created_at
           for update of q loop
    if exists (select 1 from public.assignment_questions aq where aq.question_id = r.question_id) then
      v_in_use := v_in_use || to_jsonb(r.question_id);
    elsif r.status = 'archived' then
      v_already := v_already || to_jsonb(r.question_id);
    else
      update public.questions set status = 'archived' where id = r.question_id;
      v_archived := v_archived || to_jsonb(r.question_id);
    end if;
  end loop;

  v_report := jsonb_build_object('archived', v_archived, 'in_use', v_in_use, 'already_archived', v_already);
  update public.question_import_batches set status = 'undone', undone_at = now(), undo_report = v_report where id = p_batch_id;
  return jsonb_build_object('ok', true, 'already', false) || v_report;
end;
$$;

-- Brings back (as drafts) the questions that undo archived and that are still archived.
create function public.restore_question_import_batch(p_batch_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare v_status text; v_report jsonb; v_n integer;
begin
  select status, undo_report into v_status, v_report from public.question_import_batches
  where id = p_batch_id and owner_id = (select auth.uid()) for update;
  if v_status is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_status <> 'undone' then return jsonb_build_object('ok', false, 'reason', 'not_undone'); end if;
  update public.questions q set status = 'draft'
  where q.status = 'archived'
    and q.id in (select (x #>> '{}')::uuid from jsonb_array_elements(coalesce(v_report -> 'archived', '[]'::jsonb)) x)
    and q.id in (select i.question_id from public.question_import_items i where i.batch_id = p_batch_id);
  get diagnostics v_n = row_count;
  update public.question_import_batches set status = 'done', undone_at = null where id = p_batch_id;
  return jsonb_build_object('ok', true, 'restored', v_n);
end;
$$;

revoke execute on function private.import_item_result(uuid, boolean),
  public.start_question_import_batch(uuid, text, jsonb, integer), public.import_question_item(uuid, text, text, jsonb, jsonb),
  public.finish_question_import_batch(uuid), public.undo_question_import_batch(uuid), public.restore_question_import_batch(uuid)
  from public, anon;
grant execute on function private.import_item_result(uuid, boolean),
  public.start_question_import_batch(uuid, text, jsonb, integer), public.import_question_item(uuid, text, text, jsonb, jsonb),
  public.finish_question_import_batch(uuid), public.undo_question_import_batch(uuid), public.restore_question_import_batch(uuid)
  to authenticated;

insert into private.applied_migrations (version, name) values ('20261216000100', 'question_import_batches');
commit;
