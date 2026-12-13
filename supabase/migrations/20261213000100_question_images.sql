-- M7 — תמונות בשאלות (D14). דרגת סיכון R2. גרסה: 20261213000100.
-- הורצה בייצור 13.12.2026 ~20:20 שעון ישראל, טרנזקציה אחת, באישור מפורש של Yoav ואחרי צילום מצב (מסלול א׳). הפקודות זהות למה שהורץ (הורץ בלי שורות ההערה). ביטול: docs/ux/proposals/final/M7_rollback.sql.
-- עצמאי: לא משנה אף פונקציה, מדיניות או אילוץ קיים, ולכן לא תלוי בסדר של PR 36 (M5ב, M6א, M13, M6ב, M5א-3).
-- הצילום למטלה נעשה בטריגר על snapshot_at (ש-publish_assignment כבר מעדכן, גם בגרסת M13), ולא בשינוי publish_assignment.
-- תמונות שייכות לשאלת הבסיס ומשותפות לכל גרסאות השפה שלה.
-- שאלות ומטלות קיימות: ללא שינוי. הכול נוסף.
begin;

-- ---------- 1. Bucket פרטי: PNG/JPEG/WebP עד 5MB, בלי SVG ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('question-images', 'question-images', false, 5242880, array['image/png', 'image/jpeg', 'image/webp']);

-- ---------- 2. תמונות בבנק השאלות (שורה לכל תמונה; עד 3 לשאלה) ----------
create table public.question_images (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  owner_id    uuid not null,
  path        text not null unique,   -- '<owner_id>/<question_id>/<uuid>.<png|jpg|webp>'
  mime_type   text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes  integer not null check (size_bytes between 1 and 5242880),
  width       integer check (width is null or width between 1 and 20000),
  height      integer check (height is null or height between 1 and 20000),
  alt_text    text not null default '' check (char_length(alt_text) <= 500),
  position    smallint not null check (position between 0 and 2),
  created_at  timestamptz not null default now(),
  constraint question_images_position_uq unique (question_id, position) deferrable initially deferred
);
create index question_images_question_idx on public.question_images (question_id, position);
alter table public.question_images enable row level security;
revoke all on public.question_images from anon, authenticated;
grant select on public.question_images to authenticated;
create policy "question_images: owner reads" on public.question_images for select to authenticated
  using (owner_id = (select auth.uid()));
-- כתיבה רק דרך add_question_image / update_question_image / remove_question_image

-- ---------- 3. צילום במטלה: מה שהתלמיד רואה לא משתנה כשהשאלה בבנק נערכת ----------
create table public.assignment_question_images (
  assignment_question_id uuid not null references public.assignment_questions(id) on delete cascade,
  position   smallint not null check (position between 0 and 2),
  path       text not null,
  mime_type  text not null,
  width      integer,
  height     integer,
  alt_text   text not null default '',
  primary key (assignment_question_id, position)
);
create index assignment_question_images_path_idx on public.assignment_question_images (path);
alter table public.assignment_question_images enable row level security;
revoke all on public.assignment_question_images from anon, authenticated;
grant select on public.assignment_question_images to authenticated;

create function private.student_sees_aq(p_aq_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = (select auth.uid())
    where q.id = p_aq_id and a.status in ('published', 'closed')
  );
$$;
create policy "aq_images: owner reads" on public.assignment_question_images for select to authenticated
  using (private.owns_aq(assignment_question_id));
create policy "aq_images: student reads" on public.assignment_question_images for select to authenticated
  using (private.student_sees_aq(assignment_question_id));

-- הצילום: בפרסום (snapshot_at מקבל ערך) מעתיקים את תמונות שאלת הבסיס; בהחזרה לטיוטה (snapshot_at = null) מוחקים.
create function private.snapshot_question_images() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.snapshot_at is not null and new.snapshot_at is distinct from old.snapshot_at then
    delete from public.assignment_question_images where assignment_question_id = new.id;
    insert into public.assignment_question_images (assignment_question_id, position, path, mime_type, width, height, alt_text)
    select new.id, (row_number() over (order by i.position) - 1)::smallint, i.path, i.mime_type, i.width, i.height, i.alt_text
    from public.question_images i where i.question_id = new.question_id;
  elsif new.snapshot_at is null and old.snapshot_at is not null then
    delete from public.assignment_question_images where assignment_question_id = new.id;
  end if;
  return null;
end;
$$;
create trigger assignment_questions_snapshot_images
  after update of snapshot_at on public.assignment_questions
  for each row execute function private.snapshot_question_images();

-- ---------- 4. הרשאות Storage ----------
create function private.owns_question_image_upload_path(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_f text[] := storage.foldername(p_name); v_uid uuid := (select auth.uid());
begin
  if v_uid is null or v_f is null or array_length(v_f, 1) <> 2 or v_f[1] <> v_uid::text then return false; end if;
  if v_f[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  if p_name !~ ('^' || v_f[1] || '/' || v_f[2] || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$') then return false; end if;
  return exists (select 1 from public.questions where id = v_f[2]::uuid and owner_id = v_uid);
end;
$$;
create function private.student_sees_question_image(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assignment_question_images i
                 where i.path = p_name and private.student_sees_aq(i.assignment_question_id));
$$;
-- מחיקת קובץ: רק של הבעלים, ורק כשאין לו שורה בבנק ואין מטלה שפורסמה עם הצילום שלו
create function private.question_image_deletable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[1] = (select auth.uid())::text
     and not exists (select 1 from public.question_images where path = p_name)
     and not exists (select 1 from public.assignment_question_images where path = p_name);
$$;

create policy "question-images: teacher uploads own" on storage.objects for insert to authenticated
  with check (bucket_id = 'question-images' and private.owns_question_image_upload_path(name));
create policy "question-images: teacher reads own" on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "question-images: student reads assigned" on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and private.student_sees_question_image(name));
create policy "question-images: teacher deletes unused" on storage.objects for delete to authenticated
  using (bucket_id = 'question-images' and private.question_image_deletable(name));
-- אין מדיניות update: אין דריסת קובץ; החלפה = העלאה חדשה + הסרה

-- ---------- 5. פעולות כתיבה (security definer, בדיקת בעלות בכל קריאה) ----------
-- p_position: null = at the end; otherwise inserted there and the later images move one place down (used for "replace")
create function public.add_question_image(p_question_id uuid, p_path text, p_alt text default '', p_width integer default null, p_height integer default null, p_position smallint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_obj storage.objects; v_pos smallint; v_id uuid; v_mime text; v_size bigint;
begin
  if not exists (select 1 from public.questions where id = p_question_id and owner_id = v_uid) then
    raise exception 'Question not found' using errcode = 'P0002';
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
  perform 1 from public.questions where id = p_question_id for update;   -- סדר יחיד בין שתי העלאות במקביל
  select coalesce(max(position) + 1, 0) into v_pos from public.question_images where question_id = p_question_id;
  if v_pos > 2 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  if p_position is not null and p_position between 0 and v_pos - 1 then
    update public.question_images set position = position + 1 where question_id = p_question_id and position >= p_position;
    v_pos := p_position;
  end if;
  insert into public.question_images (question_id, owner_id, path, mime_type, size_bytes, width, height, alt_text, position)
  values (p_question_id, v_uid, p_path, v_mime, v_size, p_width, p_height, left(coalesce(p_alt, ''), 500), v_pos)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'position', v_pos);
end;
$$;

create function public.update_question_image(p_id uuid, p_alt text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.question_images set alt_text = left(coalesce(p_alt, ''), 500)
  where id = p_id and owner_id = (select auth.uid());
  if not found then raise exception 'Image not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- מחזיר את הנתיב ואם מותר למחוק את הקובץ (לא, אם מטלה שפורסמה מציגה אותו)
create function public.remove_question_image(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_img public.question_images;
begin
  delete from public.question_images where id = p_id and owner_id = (select auth.uid()) returning * into v_img;
  if v_img.id is null then raise exception 'Image not found' using errcode = 'P0002'; end if;
  update public.question_images set position = position - 1
  where question_id = v_img.question_id and position > v_img.position;
  return jsonb_build_object('ok', true, 'path', v_img.path,
    'deletable', not exists (select 1 from public.assignment_question_images where path = v_img.path));
end;
$$;

revoke execute on function public.add_question_image(uuid, text, text, integer, integer, smallint), public.update_question_image(uuid, text),
  public.remove_question_image(uuid) from public, anon;
grant execute on function public.add_question_image(uuid, text, text, integer, integer, smallint), public.update_question_image(uuid, text),
  public.remove_question_image(uuid) to authenticated;
revoke execute on function private.student_sees_aq(uuid), private.snapshot_question_images(), private.owns_question_image_upload_path(text),
  private.student_sees_question_image(text), private.question_image_deletable(text) from public, anon;
grant execute on function private.student_sees_aq(uuid), private.owns_question_image_upload_path(text),
  private.student_sees_question_image(text), private.question_image_deletable(text) to authenticated;

insert into private.applied_migrations (version, name) values ('20261213000100', 'question_images');
commit;
