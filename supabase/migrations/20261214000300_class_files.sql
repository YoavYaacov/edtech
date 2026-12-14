-- =====================================================================
-- Migration: 20261214000300_class_files   (C2, class page: files card, decision 5 / D26)
-- The class teacher uploads files for the class (PDF, pictures, Word, PowerPoint, Excel; up to 20MB each);
-- the class's students can open them. Students do not upload.
--
-- Risk tier: R1. New private bucket + new table + new functions + new storage policies for the NEW bucket only.
--   * no existing function, table, policy or bucket is altered; the storage policies below all start with
--     bucket_id = 'class-files', so they add nothing to the other buckets (question-images, import-sources);
--   * the FK to classes is ON DELETE CASCADE (like assignment_classes and C1's class_links), so delete_class keeps
--     working unchanged; the stored files of a deleted class stay in the bucket (Supabase does not delete storage
--     objects from SQL), and the teacher who uploaded them can still delete them (see the delete policy);
--   * nothing in TeacherApp's schemas is touched.
-- Path of a file: '<class_id>/<uploader_id>/<uuid>.<ext>', ext one of pdf png jpg webp doc docx ppt pptx xls xlsx.
--   The name the teacher sees is kept in the table (title), not in the path.
-- Access:
--   * upload  -> a teacher who owns the class, only into '<that class>/<own id>/...', only the allowed types/size
--                (the bucket itself also enforces 20MB and the MIME list);
--   * register / rename / remove the row -> the class owner, through SECURITY DEFINER functions;
--   * open (read the object) -> the uploader, the class owner, and members of THAT class, and the last two only
--                for a file that has a row in class_files (an uploaded but unregistered file stays private);
--   * delete the object -> the uploader, and only after its row is removed (same pattern as question-images);
--   * no overwrite (no UPDATE policy): replacing = upload a new file + remove the old one.
--   * the table has RLS on and no client privileges; reading the list goes through list_class_files.
-- At most 50 files per class.
-- Prerequisite: 20261118000200 (class board: private.is_class_member / owns_class). Not applied by this file.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261118000200') then
    raise exception 'Run 20261118000200_class_board.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261214000300') then
    raise exception 'Migration 20261214000300 already applied.';
  end if;
end $$;

-- ---------- 1. private bucket ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('class-files', 'class-files', false, 20971520, array[
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

-- ---------- 2. table ----------
create table public.class_files (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes (id) on delete cascade,
  path        text not null unique,
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  mime_type   text not null,
  size_bytes  integer not null check (size_bytes between 1 and 20971520),
  created_by  uuid not null references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz
);
create index class_files_class_idx on public.class_files (class_id, created_at desc);
alter table public.class_files enable row level security;
revoke all on public.class_files from public, anon, authenticated;

-- ---------- 3. storage policies (new bucket only) ----------
create function private.class_file_upload_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_f text[] := storage.foldername(p_name); v_uid uuid := (select auth.uid());
  v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  if v_uid is null or v_f is null or array_length(v_f, 1) <> 2 or v_f[2] <> v_uid::text then return false; end if;
  if v_f[1] !~ ('^' || v_uuid || '$') then return false; end if;
  if p_name !~ ('^' || v_f[1] || '/' || v_f[2] || '/' || v_uuid || '\.(pdf|png|jpg|webp|doc|docx|ppt|pptx|xls|xlsx)$') then return false; end if;
  return private.is_teacher() and private.owns_class(v_f[1]::uuid);
end $$;

create function private.class_file_readable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[2] = (select auth.uid())::text
      or exists (select 1 from public.class_files f
                 where f.path = p_name
                   and ((private.is_teacher() and private.owns_class(f.class_id)) or private.is_class_member(f.class_id)));
$$;

create function private.class_file_deletable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[2] = (select auth.uid())::text
     and not exists (select 1 from public.class_files where path = p_name);
$$;

create policy "class-files: teacher uploads to own class" on storage.objects for insert to authenticated
  with check (bucket_id = 'class-files' and private.class_file_upload_ok(name));
create policy "class-files: owner and class members read" on storage.objects for select to authenticated
  using (bucket_id = 'class-files' and private.class_file_readable(name));
create policy "class-files: uploader deletes removed" on storage.objects for delete to authenticated
  using (bucket_id = 'class-files' and private.class_file_deletable(name));

-- ---------- 4. functions ----------
create function public.list_class_files(p_class_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_teacher() and private.owns_class(p_class_id)) and not private.is_class_member(p_class_id) then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title, 'path', f.path, 'mime_type', f.mime_type,
                     'size_bytes', f.size_bytes, 'created_at', f.created_at) order by f.created_at desc, f.id)
                   from public.class_files f where f.class_id = p_class_id), '[]'::jsonb);
end $$;

create function public.add_class_file(p_class_id uuid, p_path text, p_title text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_obj storage.objects; v_mime text; v_size bigint; v_title text := btrim(coalesce(p_title, '')); v_id uuid;
  v_types text[] := (select allowed_mime_types from storage.buckets where id = 'class-files');
begin
  if not private.is_teacher() or not private.owns_class(p_class_id) then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  if p_path is null or p_path not like p_class_id::text || '/' || v_uid::text || '/%' then
    return jsonb_build_object('ok', false, 'reason', 'bad_path');
  end if;
  if char_length(v_title) not between 1 and 200 then
    return jsonb_build_object('ok', false, 'reason', 'bad_title');
  end if;
  select * into v_obj from storage.objects where bucket_id = 'class-files' and name = p_path;
  if v_obj.name is null then
    return jsonb_build_object('ok', false, 'reason', 'not_uploaded');
  end if;
  v_mime := v_obj.metadata ->> 'mimetype';
  v_size := (v_obj.metadata ->> 'size')::bigint;
  if v_mime is null or v_size is null or v_size not between 1 and 20971520
     or not (v_mime = any (v_types)) then
    return jsonb_build_object('ok', false, 'reason', 'bad_file');
  end if;
  perform 1 from public.classes where id = p_class_id for update;   -- one at a time per class, for the limit
  if (select count(*) from public.class_files where class_id = p_class_id) >= 50 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  if exists (select 1 from public.class_files where path = p_path) then
    return jsonb_build_object('ok', false, 'reason', 'exists');
  end if;
  insert into public.class_files (class_id, path, title, mime_type, size_bytes, created_by)
  values (p_class_id, p_path, v_title, v_mime, v_size, v_uid) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function public.rename_class_file(p_id uuid, p_title text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_class uuid; v_title text := btrim(coalesce(p_title, ''));
begin
  select class_id into v_class from public.class_files where id = p_id;
  if v_class is null or not private.is_teacher() or not private.owns_class(v_class) then
    raise exception 'File not found' using errcode = 'P0002';
  end if;
  if char_length(v_title) not between 1 and 200 then
    return jsonb_build_object('ok', false, 'reason', 'bad_title');
  end if;
  update public.class_files set title = v_title, updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- removes the row and returns the stored path, so the app can then delete the object itself
create function public.remove_class_file(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_class uuid; v_path text;
begin
  select class_id into v_class from public.class_files where id = p_id;
  if v_class is null or not private.is_teacher() or not private.owns_class(v_class) then
    raise exception 'File not found' using errcode = 'P0002';
  end if;
  delete from public.class_files where id = p_id returning path into v_path;
  return jsonb_build_object('ok', true, 'path', v_path);
end $$;

revoke all on function public.list_class_files(uuid), public.add_class_file(uuid, text, text),
  public.rename_class_file(uuid, text), public.remove_class_file(uuid) from public, anon, authenticated;
grant execute on function public.list_class_files(uuid), public.add_class_file(uuid, text, text),
  public.rename_class_file(uuid, text), public.remove_class_file(uuid) to authenticated;
revoke all on function private.class_file_upload_ok(text), private.class_file_readable(text), private.class_file_deletable(text)
  from public, anon, authenticated;
grant execute on function private.class_file_upload_ok(text), private.class_file_readable(text), private.class_file_deletable(text)
  to authenticated;

insert into private.applied_migrations (version, name) values ('20261214000300', 'class_files');

commit;
