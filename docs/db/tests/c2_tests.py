"""Local tests for C2 (class files). Runs against the LOCAL replica only. Run: python3 -I docs/db/tests/c2_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2'))
K1, K2, K3 = f'{P}e1', f'{P}e2', f'{P}e3'         # K1, K3 owned by A1 (B1 in K1, B2 in K3); K2 owned by A2
FID = '11111111-1111-4111-8111-11111111111'
PDF = 'application/pdf'
def path(k, owner, n, ext='pdf'): return f"{k}/{owner}/{FID}{n}.{ext}"
def obj(k, owner, n, mime=PDF, size=1000, ext='pdf'):
    return f"insert into storage.objects (bucket_id, name, metadata) values ('class-files', '{path(k, owner, n, ext)}', '{{\"mimetype\": \"{mime}\", \"size\": {size}}}')"
def add(k, owner, n, title='דף נוסחאות', ext='pdf'): return f"select public.add_class_file('{k}', '{path(k, owner, n, ext)}', '{title}')"
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
ID = "create temp table _f as select id from public.class_files; grant select on _f to authenticated"

def build(r):
    r.apply(os.path.join(ROOT, 'C2_migration.sql'))
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.classes (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'k1'),({u('e2')},{u('a2')},{u('c2')},'k2'),({u('e3')},{u('a1')},{u('c1')},'k3');
    insert into public.class_students (class_id, course_id, student_id) values ({u('e1')},{u('c1')},{u('b1')}),({u('e3')},{u('c1')},{u('b2')});
    {obj(K1, A1, 1)}; {obj(K1, A1, 2, 'image/png', 2000, 'png')}; {obj(K1, A1, 3, 'image/svg+xml', 500, 'png')};
    {obj(K1, A1, 4, PDF, 21000000)}; {obj(K2, A2, 1)}; {obj(K3, A1, 1)};
    {obj(K1, A1, 5, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 3000, 'docx')};
    """)

def runbook():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # ---------- bucket ----------
    t('B1 bucket is private, 20MB, 10 types', None, 'postgres', "select public::text || ':' || file_size_limit || ':' || cardinality(allowed_mime_types) from storage.buckets where id = 'class-files'", 'val=false:20971520:10')
    t('B2 other buckets untouched', None, 'postgres', "select file_size_limit || ':' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'question-images'", 'val=5242880:image/png,image/jpeg,image/webp')
    # ---------- add ----------
    t('A1 owner registers an uploaded PDF', A1, 'authenticated', add(K1, A1, 1), 'json={"ok": true}')
    t('A2 a picture is fine', A1, 'authenticated', add(K1, A1, 2, ext='png'), 'json={"ok": true}')
    t('A3 a Word file is fine', A1, 'authenticated', add(K1, A1, 5, ext='docx'), 'json={"ok": true}')
    t('A4 a type outside the list is refused', A1, 'authenticated', add(K1, A1, 3, ext='png'), 'json={"ok": false, "reason": "bad_file"}')
    t('A5 over 20MB is refused', A1, 'authenticated', add(K1, A1, 4), 'json={"ok": false, "reason": "bad_file"}')
    t('A6 not uploaded yet', A1, 'authenticated', add(K1, A1, 9), 'json={"ok": false, "reason": "not_uploaded"}')
    t('A7 path of another class refused', A1, 'authenticated', f"select public.add_class_file('{K1}', '{path(K3, A1, 1)}', 'x')", 'json={"ok": false, "reason": "bad_path"}')
    t('A8 empty name refused', A1, 'authenticated', add(K1, A1, 1, title='  '), 'json={"ok": false, "reason": "bad_title"}')
    t('A9 the same file twice', None, 'postgres', [S(A1, add(K1, A1, 1)), S(A1, add(K1, A1, 1))], 'json={"ok": false, "reason": "exists"}')
    t('A10 another teacher cannot add to my class', A2, 'authenticated', add(K1, A2, 1), 'err=P0002:Class not found')
    t('A11 a member student cannot add', B1, 'authenticated', add(K1, B1, 1), 'err=P0002:Class not found')
    t('A12 anon cannot call', None, 'postgres', [('anon', None, add(K1, A1, 1))], 'err=42501:')
    t('A13 direct insert not allowed', A1, 'authenticated', f"insert into public.class_files (class_id, path, title, mime_type, size_bytes, created_by) values ('{K1}', 'x', 'x', 'application/pdf', 1, '{A1}')", 'err=42501:')
    t('A14 the 51st file is refused (limit 50)', None, 'postgres', [
        PG(f"insert into public.class_files (class_id, path, title, mime_type, size_bytes, created_by) select {u('e1')}, 'p' || g, 't', 'application/pdf', 1, {u('a1')} from generate_series(1, 50) g"),
        S(A1, add(K1, A1, 1))], 'json={"ok": false, "reason": "limit"}')
    t('A15 the name is trimmed and the type and size come from the stored file', None, 'postgres', [S(A1, add(K1, A1, 2, title='  שרטוט  ', ext='png')), PG("select title || '|' || mime_type || '|' || size_bytes from public.class_files")], 'val=שרטוט|image/png|2000')
    # ---------- read the list ----------
    t('R1 owner lists', None, 'postgres', [S(A1, add(K1, A1, 1)), S(A1, f"select jsonb_array_length(public.list_class_files('{K1}'))")], 'val=1')
    t('R2 member lists', None, 'postgres', [S(A1, add(K1, A1, 1)), S(B1, f"select jsonb_array_length(public.list_class_files('{K1}'))")], 'val=1')
    t('R3 student of another class cannot list', None, 'postgres', [S(A1, add(K1, A1, 1)), S(B2, f"select public.list_class_files('{K1}')")], 'err=P0002:Class not found')
    t('R4 other teacher cannot list', A2, 'authenticated', f"select public.list_class_files('{K1}')", 'err=P0002:Class not found')
    t('R5 empty list is []', A1, 'authenticated', f"select public.list_class_files('{K1}')::text", 'val=[]')
    t('R6 direct select not allowed', A1, 'authenticated', "select * from public.class_files", 'err=42501:')
    # ---------- rename / remove ----------
    t('U1 owner renames', None, 'postgres', [S(A1, add(K1, A1, 1)), PG(ID), S(A1, "select public.rename_class_file((select id from _f), 'סיכום פרק 3')"), PG("select title from public.class_files")], 'val=סיכום פרק 3')
    t('U2 member cannot rename', None, 'postgres', [S(A1, add(K1, A1, 1)), PG(ID), S(B1, "select public.rename_class_file((select id from _f), 'x')")], 'err=P0002:File not found')
    t('U3 remove returns the path and deletes the row', None, 'postgres', [S(A1, add(K1, A1, 1)), PG(ID), S(A1, "select public.remove_class_file((select id from _f))->>'path'")], f'val={path(K1, A1, 1)}')
    t('U4 other teacher cannot remove', None, 'postgres', [S(A1, add(K1, A1, 1)), PG(ID), S(A2, "select public.remove_class_file((select id from _f))")], 'err=P0002:File not found')
    # ---------- storage policy helpers ----------
    t('S1 upload: own class, own folder, allowed name', A1, 'authenticated', f"select private.class_file_upload_ok('{path(K1, A1, 7)}')", 'val=True')
    t('S2 upload: class of another teacher', A1, 'authenticated', f"select private.class_file_upload_ok('{path(K2, A1, 7)}')", 'val=False')
    t('S3 upload: someone else\'s folder', A1, 'authenticated', f"select private.class_file_upload_ok('{path(K1, A2, 7)}')", 'val=False')
    t('S4 upload: extension outside the list', A1, 'authenticated', f"select private.class_file_upload_ok('{K1}/{A1}/{FID}7.exe')", 'val=False')
    t('S5 upload: not a uuid file name', A1, 'authenticated', f"select private.class_file_upload_ok('{K1}/{A1}/../x.pdf')", 'val=False')
    t('S6 upload: extra folder', A1, 'authenticated', f"select private.class_file_upload_ok('{K1}/{A1}/x/{FID}7.pdf')", 'val=False')
    t('S7 upload: a member student cannot upload', B1, 'authenticated', f"select private.class_file_upload_ok('{path(K1, B1, 7)}')", 'val=False')
    t('S8 read: member reads a registered file', None, 'postgres', [S(A1, add(K1, A1, 1)), S(B1, f"select private.class_file_readable('{path(K1, A1, 1)}')")], 'val=True')
    t('S9 read: member cannot read an unregistered file', B1, 'authenticated', f"select private.class_file_readable('{path(K1, A1, 1)}')", 'val=False')
    t('S10 read: student of another class cannot read', None, 'postgres', [S(A1, add(K1, A1, 1)), S(B2, f"select private.class_file_readable('{path(K1, A1, 1)}')")], 'val=False')
    t('S11 read: other teacher cannot read', None, 'postgres', [S(A1, add(K1, A1, 1)), S(A2, f"select private.class_file_readable('{path(K1, A1, 1)}')")], 'val=False')
    t('S12 read: uploader reads before registering (preview)', A1, 'authenticated', f"select private.class_file_readable('{path(K1, A1, 1)}')", 'val=True')
    t('S13 delete: a registered file cannot be deleted', None, 'postgres', [S(A1, add(K1, A1, 1)), S(A1, f"select private.class_file_deletable('{path(K1, A1, 1)}')")], 'val=False')
    t('S14 delete: after remove, the uploader can delete', None, 'postgres', [S(A1, add(K1, A1, 1)), PG(ID), S(A1, "select public.remove_class_file((select id from _f))"), S(A1, f"select private.class_file_deletable('{path(K1, A1, 1)}')")], 'val=True')
    t('S15 delete: another teacher cannot delete my file', A2, 'authenticated', f"select private.class_file_deletable('{path(K1, A1, 1)}')", 'val=False')
    t('S16 delete: files of a deleted class stay deletable by the uploader', None, 'postgres', [S(A1, add(K1, A1, 1)), S(A1, f"select public.delete_class('{K1}')"), S(A1, f"select private.class_file_deletable('{path(K1, A1, 1)}')")], 'val=True')
    # ---------- existing objects ----------
    t('X1 delete_class still works and removes the rows', None, 'postgres', [S(A1, add(K1, A1, 1)), S(A1, f"select public.delete_class('{K1}')"), PG("select count(*) from public.class_files")], 'val=0')
    t('X2 question-images policies unchanged (4)', None, 'postgres', "select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'question-images:%'", 'val=4')
    t('M1 registry row', None, 'postgres', "select name from private.applied_migrations where version = '20261214000300'", 'val=class_files')
    r.run(T); r.finish()

def rollback_check():
    r = Runner(); r.apply(os.path.join(ROOT, 'C2_migration.sql'), os.path.join(ROOT, 'C2_rollback.sql'))
    r.cur.execute("""select (select count(*) from pg_class where relname = 'class_files')
      + (select count(*) from pg_proc where proname in ('list_class_files','add_class_file','rename_class_file','remove_class_file','class_file_upload_ok','class_file_readable','class_file_deletable'))
      + (select count(*) from pg_policies where policyname like 'class-files:%')
      + (select count(*) from storage.buckets where id = 'class-files')
      + (select count(*) from private.applied_migrations where version = '20261214000300')""")
    left = r.cur.fetchone()[0]; r.c.rollback(); print('rollback leftovers:', left); return left == 0

if __name__ == '__main__':
    ok = rollback_check()
    if not ok: sys.exit(1)
    runbook()
