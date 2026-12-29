-- M19 — תמונות ושרטוטים בתוך פתרונות. גרסה 20261229000100. דרגת סיכון R2 (טריגר קיים, שתי פונקציות קיימות, מדיניות Storage חדשה).
-- אושרה מראש על ידי Yoav (29.12.2026, "מאשר מראש"). גיבוי ושחזור: /mnt/project-files/backups/solution-images-2026-12-29/ ו-docs/ux/proposals/final/M19_rollback.sql.
-- מה זה מאפשר: עד 3 תמונות בפתרון של שאלה, ועד 3 בפתרון של כל סעיף. התלמיד רואה אותן רק כשהפתרון עצמו נחשף לו.
-- נתונים קיימים: ללא שינוי. שתי טבלאות בנק חדשות ריקות + טבלת צילום חדשה ריקה. אף שורה קיימת לא משתנה.
-- עקרונות זהים ל-M7/M8: אותו bucket פרטי, אותו מבנה נתיב '<owner>/<question>/<uuid>.<ext>', כתיבה רק דרך פונקציות,
-- צילום בפרסום כך שעריכה בבנק לא משנה מטלה שפורסמה.
begin;

-- ---------- 1. בנק: תמונות בפתרון של שאלה ובפתרון של סעיף ----------
create table public.question_solution_images (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  owner_id    uuid not null,
  path        text not null unique,
  mime_type   text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes  integer not null check (size_bytes between 1 and 5242880),
  width       integer check (width is null or width between 1 and 20000),
  height      integer check (height is null or height between 1 and 20000),
  alt_text    text not null default '' check (char_length(alt_text) <= 500),
  position    smallint not null check (position between 0 and 2),
  created_at  timestamptz not null default now(),
  constraint question_solution_images_position_uq unique (question_id, position) deferrable initially deferred
);

create table public.question_part_solution_images (
  id          uuid primary key default gen_random_uuid(),
  part_id     uuid not null references public.question_parts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  owner_id    uuid not null,
  path        text not null unique,
  mime_type   text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes  integer not null check (size_bytes between 1 and 5242880),
  width       integer check (width is null or width between 1 and 20000),
  height      integer check (height is null or height between 1 and 20000),
  alt_text    text not null default '' check (char_length(alt_text) <= 500),
  position    smallint not null check (position between 0 and 2),
  created_at  timestamptz not null default now(),
  constraint question_part_solution_images_position_uq unique (part_id, position) deferrable initially deferred
);
create index question_part_solution_images_question_idx on public.question_part_solution_images (question_id);

alter table public.question_solution_images enable row level security;
alter table public.question_part_solution_images enable row level security;
revoke all on public.question_solution_images, public.question_part_solution_images from anon, authenticated;
grant select on public.question_solution_images, public.question_part_solution_images to authenticated;
create policy "question_solution_images: owner reads" on public.question_solution_images for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "question_part_solution_images: owner reads" on public.question_part_solution_images for select to authenticated
  using (owner_id = (select auth.uid()));

-- ---------- 2. צילום במטלה ----------
create table public.assignment_question_solution_images (
  assignment_question_id uuid not null references public.assignment_questions(id) on delete cascade,
  position   smallint not null check (position between 0 and 2),
  path       text not null,
  mime_type  text not null,
  width      integer,
  height     integer,
  alt_text   text not null default '',
  primary key (assignment_question_id, position)
);
create index assignment_question_solution_images_path_idx on public.assignment_question_solution_images (path);
alter table public.assignment_question_solution_images enable row level security;
revoke all on public.assignment_question_solution_images from anon, authenticated;
grant select on public.assignment_question_solution_images to authenticated;
create policy "aq_solution_images: owner reads" on public.assignment_question_solution_images for select to authenticated
  using (private.owns_aq(assignment_question_id));
-- תלמיד: בדיוק כשהוא יכול לקרוא את הפתרון עצמו. השאילתה רצה בהרשאות התלמיד, ולכן המדיניות של
-- assignment_question_solutions (חשיפה, הגדרות המטלה, נמען) חלה עליה כמו שהיא, בלי להעתיק אותה לכאן.
create policy "aq_solution_images: student reads revealed" on public.assignment_question_solution_images for select to authenticated
  using (exists (select 1 from public.assignment_question_solutions s
                 where s.assignment_question_id = assignment_question_solution_images.assignment_question_id));

-- שאלה רגילה: בפרסום (snapshot_at מקבל ערך) מעתיקים גם את תמונות הפתרון; בהחזרה לטיוטה מוחקים. (גוף זהה ל-M7 + שורות 'M19')
create or replace function private.snapshot_question_images() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.snapshot_at is not null and new.snapshot_at is distinct from old.snapshot_at then
    delete from public.assignment_question_images where assignment_question_id = new.id;
    insert into public.assignment_question_images (assignment_question_id, position, path, mime_type, width, height, alt_text)
    select new.id, (row_number() over (order by i.position) - 1)::smallint, i.path, i.mime_type, i.width, i.height, i.alt_text
    from public.question_images i where i.question_id = new.question_id;
    -- M19: פתרון של שאלה בלי סעיפים (בשאלה עם סעיפים הפתרון נמצא בכל סעיף)
    delete from public.assignment_question_solution_images where assignment_question_id = new.id;
    if new.parent_id is null and not exists (select 1 from public.question_parts where question_id = new.question_id) then
      insert into public.assignment_question_solution_images (assignment_question_id, position, path, mime_type, width, height, alt_text)
      select new.id, (row_number() over (order by i.position) - 1)::smallint, i.path, i.mime_type, i.width, i.height, i.alt_text
      from public.question_solution_images i where i.question_id = new.question_id;
    end if;
  elsif new.snapshot_at is null and old.snapshot_at is not null then
    delete from public.assignment_question_images where assignment_question_id = new.id;
    delete from public.assignment_question_solution_images where assignment_question_id = new.id;   -- M19
  end if;
  return null;
end;
$$;

-- סעיף: publish_assignment יוצר שורת-בת לכל סעיף ב-INSERT (עם snapshot_at). מעתיקים את תמונות הפתרון של הסעיף.
create function private.snapshot_part_solution_images() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.assignment_question_solution_images (assignment_question_id, position, path, mime_type, width, height, alt_text)
  select new.id, (row_number() over (order by i.position) - 1)::smallint, i.path, i.mime_type, i.width, i.height, i.alt_text
  from public.question_part_solution_images i where i.part_id = new.part_id;
  return null;
end;
$$;
create trigger assignment_questions_snapshot_part_solution_images
  after insert on public.assignment_questions
  for each row when (new.parent_id is not null and new.snapshot_at is not null)
  execute function private.snapshot_part_solution_images();

-- ---------- 3. Storage ----------
-- תלמיד קורא קובץ של תמונת פתרון רק אם הוא רואה את שורת הצילום שלה. security invoker בכוונה: המדיניות של
-- assignment_question_solution_images (ודרכה של הפתרון עצמו) נבדקת בהרשאות התלמיד.
create function private.sees_solution_image(p_name text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.assignment_question_solution_images i where i.path = p_name);
$$;
create policy "question-images: student reads revealed solution" on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and private.sees_solution_image(name));

create or replace function private.question_image_deletable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[1] = (select auth.uid())::text
     and not exists (select 1 from public.question_images where path = p_name)
     and not exists (select 1 from public.question_part_images where path = p_name)
     and not exists (select 1 from public.assignment_question_images where path = p_name)
     and not exists (select 1 from public.question_solution_images where path = p_name)            -- M19
     and not exists (select 1 from public.question_part_solution_images where path = p_name)       -- M19
     and not exists (select 1 from public.assignment_question_solution_images where path = p_name); -- M19
$$;

-- ---------- 4. פעולות כתיבה ----------
-- p_part_id: null = פתרון השאלה; אחרת פתרון הסעיף (שחייב להיות של אותה שאלה). p_position כמו ב-add_question_image.
create function public.add_solution_image(p_question_id uuid, p_part_id uuid, p_path text, p_alt text default '',
  p_width integer default null, p_height integer default null, p_position smallint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_obj storage.objects; v_pos smallint; v_id uuid; v_mime text; v_size bigint;
begin
  if not exists (select 1 from public.questions where id = p_question_id and owner_id = v_uid) then
    raise exception 'Question not found' using errcode = 'P0002';
  end if;
  if p_part_id is not null and not exists (select 1 from public.question_parts where id = p_part_id and question_id = p_question_id) then
    raise exception 'Part not found' using errcode = 'P0002';
  end if;
  if p_path is null or p_path not like v_uid::text || '/' || p_question_id::text || '/%' then
    return jsonb_build_object('ok', false, 'reason', 'bad_path');
  end if;
  select * into v_obj from storage.objects where bucket_id = 'question-images' and name = p_path;
  if v_obj.name is null then
    return jsonb_build_object('ok', false, 'reason', 'not_uploaded');
  end if;
  v_mime := v_obj.metadata ->> 'mimetype';
  v_size := (v_obj.metadata ->> 'size')::bigint;
  if v_mime is null or v_mime not in ('image/png', 'image/jpeg', 'image/webp') or v_size is null or v_size not between 1 and 5242880 then
    return jsonb_build_object('ok', false, 'reason', 'bad_file');
  end if;
  perform 1 from public.questions where id = p_question_id for update;
  if p_part_id is null then
    select coalesce(max(position) + 1, 0) into v_pos from public.question_solution_images where question_id = p_question_id;
  else
    select coalesce(max(position) + 1, 0) into v_pos from public.question_part_solution_images where part_id = p_part_id;
  end if;
  if v_pos > 2 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  if p_position is not null and p_position between 0 and v_pos - 1 then
    if p_part_id is null then
      update public.question_solution_images set position = position + 1 where question_id = p_question_id and position >= p_position;
    else
      update public.question_part_solution_images set position = position + 1 where part_id = p_part_id and position >= p_position;
    end if;
    v_pos := p_position;
  end if;
  if p_part_id is null then
    insert into public.question_solution_images (question_id, owner_id, path, mime_type, size_bytes, width, height, alt_text, position)
    values (p_question_id, v_uid, p_path, v_mime, v_size, p_width, p_height, left(coalesce(p_alt, ''), 500), v_pos)
    returning id into v_id;
  else
    insert into public.question_part_solution_images (part_id, question_id, owner_id, path, mime_type, size_bytes, width, height, alt_text, position)
    values (p_part_id, p_question_id, v_uid, p_path, v_mime, v_size, p_width, p_height, left(coalesce(p_alt, ''), 500), v_pos)
    returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'position', v_pos);
end;
$$;

create function public.update_solution_image(p_id uuid, p_alt text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.question_solution_images set alt_text = left(coalesce(p_alt, ''), 500)
  where id = p_id and owner_id = (select auth.uid());
  if not found then
    update public.question_part_solution_images set alt_text = left(coalesce(p_alt, ''), 500)
    where id = p_id and owner_id = (select auth.uid());
    if not found then raise exception 'Image not found' using errcode = 'P0002'; end if;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create function public.remove_solution_image(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_q public.question_solution_images; v_p public.question_part_solution_images; v_path text;
begin
  delete from public.question_solution_images where id = p_id and owner_id = (select auth.uid()) returning * into v_q;
  if v_q.id is not null then
    update public.question_solution_images set position = position - 1 where question_id = v_q.question_id and position > v_q.position;
    v_path := v_q.path;
  else
    delete from public.question_part_solution_images where id = p_id and owner_id = (select auth.uid()) returning * into v_p;
    if v_p.id is null then raise exception 'Image not found' using errcode = 'P0002'; end if;
    update public.question_part_solution_images set position = position - 1 where part_id = v_p.part_id and position > v_p.position;
    v_path := v_p.path;
  end if;
  return jsonb_build_object('ok', true, 'path', v_path,
    'deletable', not exists (select 1 from public.assignment_question_solution_images where path = v_path));
end;
$$;

-- ---------- 5. פונקציות קיימות (גוף חי + שינויים מסומנים 'M19') ----------
-- ייבוא: כמה תמונות פתרון כבר קיימות, כדי שהרצה חוזרת לא תעלה אותן פעמיים
CREATE OR REPLACE FUNCTION private.import_item_result(p_question_id uuid, p_existing boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'ok', true, 'question_id', p_question_id, 'existing', p_existing,
    'part_ids', coalesce((select jsonb_agg(qp.id order by qp.position) from public.question_parts qp where qp.question_id = p_question_id), '[]'::jsonb),
    'images', (select count(*) from public.question_images i where i.question_id = p_question_id),
    'part_images', coalesce((select jsonb_agg((select count(*) from public.question_part_images pi where pi.part_id = qp.id) order by qp.position)
                             from public.question_parts qp where qp.question_id = p_question_id), '[]'::jsonb),
    'solution_images', (select count(*) from public.question_solution_images i where i.question_id = p_question_id),   -- M19
    'part_solution_images', coalesce((select jsonb_agg((select count(*) from public.question_part_solution_images pi where pi.part_id = qp.id) order by qp.position)
                             from public.question_parts qp where qp.question_id = p_question_id), '[]'::jsonb));        -- M19
$function$;

-- סעיף שנמחק לוקח איתו גם את תמונות הפתרון שלו: מחזירים גם את הקבצים שלהן, כדי שהדפדפן ימחק את מה שלא בשימוש
CREATE OR REPLACE FUNCTION public.save_question_parts(p_question_id uuid, p_parts jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_el jsonb; v_i int := 0; v_id uuid; v_ids uuid[] := '{}'; v_hint jsonb; v_levels smallint[];
  v_removed jsonb;
begin
  if not exists (select 1 from public.questions where id = p_question_id and owner_id = v_uid) then
    raise exception 'Question not found' using errcode = 'P0002';
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' then return jsonb_build_object('ok', false, 'reason', 'bad_input'); end if;
  if jsonb_array_length(p_parts) > 26 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
  perform 1 from public.questions where id = p_question_id for update;

  if exists (select 1 from jsonb_array_elements(p_parts) e
             where nullif(e ->> 'id', '') is not null
               and not exists (select 1 from public.question_parts qp where qp.id = (e ->> 'id')::uuid and qp.question_id = p_question_id)) then
    return jsonb_build_object('ok', false, 'reason', 'bad_part');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('path', x.path)), '[]'::jsonb) into v_removed
  from (select i.path from public.question_part_images i join public.question_parts qp on qp.id = i.part_id
        where qp.question_id = p_question_id
          and qp.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_parts) e where nullif(e ->> 'id', '') is not null)
        union all   -- M19
        select i.path from public.question_part_solution_images i join public.question_parts qp on qp.id = i.part_id
        where qp.question_id = p_question_id
          and qp.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_parts) e where nullif(e ->> 'id', '') is not null)) x;
  delete from public.question_parts qp where qp.question_id = p_question_id
    and qp.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_parts) e where nullif(e ->> 'id', '') is not null);

  for v_el in select * from jsonb_array_elements(p_parts) loop
    v_id := nullif(v_el ->> 'id', '')::uuid;
    if v_id is null then
      insert into public.question_parts (question_id, position, label, body_md, points)
      values (p_question_id, v_i, left(btrim(coalesce(v_el ->> 'label', '')), 20), coalesce(v_el ->> 'body_md', ''),
              nullif(v_el ->> 'points', '')::numeric)
      returning id into v_id;
    else
      update public.question_parts set position = v_i, label = left(btrim(coalesce(v_el ->> 'label', '')), 20),
        body_md = coalesce(v_el ->> 'body_md', ''), points = nullif(v_el ->> 'points', '')::numeric
      where id = v_id;
    end if;
    v_ids := v_ids || v_id;

    v_levels := '{}';
    for v_hint in select * from jsonb_array_elements(coalesce(v_el -> 'hints', '[]'::jsonb)) loop
      if btrim(coalesce(v_hint ->> 'content_md', '')) <> '' then
        insert into public.question_part_hints (part_id, level, content_md)
        values (v_id, (v_hint ->> 'level')::smallint, v_hint ->> 'content_md')
        on conflict (part_id, level) do update set content_md = excluded.content_md;
        v_levels := v_levels || (v_hint ->> 'level')::smallint;
      end if;
    end loop;
    delete from public.question_part_hints where part_id = v_id and not (level = any (v_levels));

    insert into public.question_part_solutions (part_id, solution_code, explanation_md, final_answer_md)
    values (v_id, coalesce(v_el -> 'solution' ->> 'solution_code', ''), coalesce(v_el -> 'solution' ->> 'explanation_md', ''),
            coalesce(v_el -> 'solution' ->> 'final_answer_md', ''))
    on conflict (part_id) do update set solution_code = excluded.solution_code,
      explanation_md = excluded.explanation_md, final_answer_md = excluded.final_answer_md;
    v_i := v_i + 1;
  end loop;

  update public.questions set updated_at = now() where id = p_question_id;
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids),
    'removed_images', (select coalesce(jsonb_agg(jsonb_build_object('path', x ->> 'path',
        'deletable', not exists (select 1 from public.assignment_question_images a where a.path = x ->> 'path')
                     and not exists (select 1 from public.question_images b where b.path = x ->> 'path')
                     and not exists (select 1 from public.assignment_question_solution_images c where c.path = x ->> 'path'))), '[]'::jsonb)   -- M19
      from jsonb_array_elements(v_removed) x));
end;
$function$;

revoke execute on function public.add_solution_image(uuid, uuid, text, text, integer, integer, smallint),
  public.update_solution_image(uuid, text), public.remove_solution_image(uuid) from public, anon;
grant execute on function public.add_solution_image(uuid, uuid, text, text, integer, integer, smallint),
  public.update_solution_image(uuid, text), public.remove_solution_image(uuid) to authenticated;
revoke execute on function private.snapshot_part_solution_images(), private.sees_solution_image(text) from public, anon;
grant execute on function private.sees_solution_image(text) to authenticated;

insert into private.applied_migrations (version, name) values ('20261229000100', 'solution_images');
commit;
