-- Rollback for 20261214000300_class_files (C2). Removes only what C2 added.
-- Deletes the list of class files. The bucket can be dropped only when it is empty: delete its files first
-- (Dashboard > Storage > class-files, or the Storage API); otherwise this script stops before changing anything.
begin;
do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261214000300') then
    raise exception 'C2 (20261214000300) is not applied.';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'class-files') then
    raise exception 'The class-files bucket still holds files. Delete them through Storage first.';
  end if;
end $$;
drop policy "class-files: teacher uploads to own class" on storage.objects;
drop policy "class-files: owner and class members read" on storage.objects;
drop policy "class-files: uploader deletes removed" on storage.objects;
drop function public.remove_class_file(uuid);
drop function public.rename_class_file(uuid, text);
drop function public.add_class_file(uuid, text, text);
drop function public.list_class_files(uuid);
drop function private.class_file_deletable(text);
drop function private.class_file_readable(text);
drop function private.class_file_upload_ok(text);
drop table public.class_files;
delete from storage.buckets where id = 'class-files';
delete from private.applied_migrations where version = '20261214000300';
commit;
