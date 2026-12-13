"""Local tests for M7 (question images). Runs against the LOCAL replica only. Run: python3 -I docs/db/tests/m7_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2'))
F1, F2 = f'{P}f1', f'{P}f2'                     # F1 owned by A1, F2 owned by A2
IMG = '11111111-1111-4111-8111-11111111111'
def path(owner, q, n, ext='png'): return f"{owner}/{q}/{IMG}{n}.{ext}"
def obj(owner, q, n, mime='image/png', size=1000, ext='png'):
    return f"insert into storage.objects (bucket_id, name, metadata) values ('question-images', '{path(owner, q, n, ext)}', '{{\"mimetype\": \"{mime}\", \"size\": {size}}}')"
def add(owner, q, n, alt='תיאור', ext='png'): return f"select public.add_question_image('{q}', '{path(owner, q, n, ext)}', '{alt}', 800, 600)"
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
POL = lambda name, cmd: f"select private.{name}"

def build(r):
    r.apply(os.path.join(ROOT, 'M7_migration.sql'))
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2');
    insert into public.questions (id, owner_id, course_id, title, status, question_type) values
      ({u('f1')},{u('a1')},{u('c1')},'Q1','ready','text'), ({u('f2')},{u('a2')},{u('c2')},'Q2','ready','text');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b2')},'active');
    insert into public.assignments (id, owner_id, course_id, title) values ({u('91')},{u('a1')},{u('c1')},'g1');
    insert into public.assignment_questions (id, assignment_id, question_id, position) values ({u('81')},{u('91')},{u('f1')},1);
    insert into public.assignment_students (assignment_id, student_id) values ({u('91')},{u('b1')});
    {obj(A1, F1, 1)}; {obj(A1, F1, 2, 'image/jpeg', 2000, 'jpg')}; {obj(A1, F1, 3)}; {obj(A1, F1, 4)}; {obj(A2, F2, 1)};
    {obj(A1, F1, 5, 'image/svg+xml')}; {obj(A1, F1, 6, 'image/png', 6000000)};
    """)

PUBLISH = f"update public.assignment_questions set snapshot_at = now() where id = {u('81')}; update public.assignments set status = 'published', published_at = now() where id = {u('91')}"
UNPUBLISH = f"update public.assignment_questions set snapshot_at = null where id = {u('81')}; update public.assignments set status = 'draft' where id = {u('91')}"

def runbook():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # ---------- add ----------
    t('A1 owner adds an image', A1, 'authenticated', add(A1, F1, 1), 'json={"ok": true, "position": 0}')
    t('A2 positions run 0,1,2', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, add(A1, F1, 2, ext='jpg')), S(A1, add(A1, F1, 3))], 'json={"ok": true, "position": 2}')
    t('A3 a 4th image is refused (limit 3)', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, add(A1, F1, 2, ext='jpg')), S(A1, add(A1, F1, 3)), S(A1, add(A1, F1, 4))], 'json={"ok": false, "reason": "limit"}')
    t('A4 mime and size come from the stored object, not the client', None, 'postgres', [S(A1, add(A1, F1, 2, ext='jpg')), S(A1, f"select mime_type || ':' || size_bytes from public.question_images")], 'val=image/jpeg:2000')
    t('A5 another teacher cannot add to my question', A2, 'authenticated', add(A1, F1, 1), 'err=P0002:Question not found')
    t('A6 a student cannot add', B1, 'authenticated', add(A1, F1, 1), 'err=P0002:Question not found')
    t('A7 path outside <me>/<question>/ is refused', A1, 'authenticated', f"select public.add_question_image('{F1}', '{path(A2, F2, 1)}')", 'json={"ok": false, "reason": "bad_path"}')
    t('A8 file that was never uploaded is refused', A1, 'authenticated', f"select public.add_question_image('{F1}', '{path(A1, F1, 9)}')", 'json={"ok": false, "reason": "not_uploaded"}')
    t('A9 SVG is refused', A1, 'authenticated', f"select public.add_question_image('{F1}', '{A1}/{F1}/{IMG}5.png')", 'json={"ok": false, "reason": "bad_file"}')
    t('A10 over 5MB is refused', A1, 'authenticated', f"select public.add_question_image('{F1}', '{A1}/{F1}/{IMG}6.png')", 'json={"ok": false, "reason": "bad_file"}')
    t('A11 the same file twice is refused', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, add(A1, F1, 1))], 'err=23505:')
    t('A12 direct insert is not allowed', A1, 'authenticated', f"insert into public.question_images (question_id, owner_id, path, mime_type, size_bytes, position) values ('{F1}', '{A1}', 'x', 'image/png', 1, 0)", 'err=42501:')
    t('A13 anon cannot call', None, 'postgres', [('anon', None, add(A1, F1, 1))], 'err=42501:')
    t('A15 insert at a position shifts the later images', None, 'postgres', [S(A1, add(A1, F1, 1, 'a')), S(A1, add(A1, F1, 3, 'c')),
        S(A1, f"select public.add_question_image('{F1}', '{path(A1, F1, 2, 'jpg')}', 'b', null, null, 1::smallint)"), S(A1, "select string_agg(alt_text, '' order by position) from public.question_images")], 'val=abc')
    t('A16 a position past the end just appends', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, f"select public.add_question_image('{F1}', '{path(A1, F1, 3)}', 'x', null, null, 2::smallint)")], 'json={"ok": true, "position": 1}')
    t('A17 replace = remove, then add at the same place', None, 'postgres', [S(A1, add(A1, F1, 1, 'a')), S(A1, add(A1, F1, 2, 'b', 'jpg')), S(A1, add(A1, F1, 3, 'c')),
        S(A1, "select public.remove_question_image((select id from public.question_images where position = 1))"),
        S(A1, f"select public.add_question_image('{F1}', '{path(A1, F1, 4)}', 'B', null, null, 1::smallint)"), S(A1, "select string_agg(alt_text, '' order by position) from public.question_images")], 'val=aBc')
    t('A14 alt text is capped at 500', None, 'postgres', [S(A1, f"select public.add_question_image('{F1}', '{path(A1, F1, 1)}', repeat('א', 900))"), S(A1, "select char_length(alt_text) from public.question_images")], 'val=500')
    # ---------- read ----------
    t('R1 owner reads own images', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, "select * from public.question_images")], 'rows=1')
    t('R2 other teacher reads none', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A2, "select * from public.question_images")], 'rows=0')
    t('R3 student reads none of the bank', None, 'postgres', [S(A1, add(A1, F1, 1)), S(B1, "select * from public.question_images")], 'rows=0')
    # ---------- alt / remove ----------
    t('U1 owner updates alt', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, "select public.update_question_image((select id from public.question_images), 'חדש')"), S(A1, "select alt_text from public.question_images")], 'val=חדש')
    t('U2 other teacher cannot update alt', None, 'postgres', [S(A1, add(A1, F1, 1)), PG("create temp table _i as select id from public.question_images; grant select on _i to authenticated"), S(A2, "select public.update_question_image((select id from _i), 'x')")], 'err=P0002:')
    t('D1 remove compacts positions', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, add(A1, F1, 2, ext='jpg')), S(A1, add(A1, F1, 3)),
        S(A1, "select public.remove_question_image((select id from public.question_images where position = 0))"), S(A1, "select string_agg(position::text, ',' order by position) from public.question_images")], 'val=0,1')
    t('D2 remove of an unpublished image says the file can be deleted', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, "select public.remove_question_image((select id from public.question_images))")], 'json={"ok": true, "deletable": true}')
    t('D3 other teacher cannot remove', None, 'postgres', [S(A1, add(A1, F1, 1)), PG("create temp table _j as select id from public.question_images; grant select on _j to authenticated"), S(A2, "select public.remove_question_image((select id from _j))")], 'err=P0002:')
    # ---------- snapshot ----------
    t('P1 publish copies images into the assignment', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, add(A1, F1, 2, ext='jpg')), PG(PUBLISH), PG("select count(*) from public.assignment_question_images")], 'val=2')
    t('P2 editing the bank after publish leaves the snapshot alone', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(A1, "select public.update_question_image((select id from public.question_images), 'אחר')"), PG("select alt_text from public.assignment_question_images")], 'val=תיאור')
    t('P3 removing from the bank after publish: file must stay', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(A1, "select public.remove_question_image((select id from public.question_images))")], 'json={"ok": true, "deletable": false}')
    t('P4 unpublish clears the snapshot', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), PG(UNPUBLISH), PG("select count(*) from public.assignment_question_images")], 'val=0')
    t('P5 republish takes the current bank images', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), PG(UNPUBLISH), S(A1, add(A1, F1, 3)), PG(PUBLISH), PG("select count(*) from public.assignment_question_images")], 'val=2')
    t('P6 other column updates do not touch the snapshot', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(A1, add(A1, F1, 3)), PG(f"update public.assignment_questions set title = 't' where id = {u('81')}"), PG("select count(*) from public.assignment_question_images")], 'val=1')
    t('P7 assigned student sees the snapshot rows', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(B1, "select * from public.assignment_question_images")], 'rows=1')
    t('P8 unassigned student sees none', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(B2, "select * from public.assignment_question_images")], 'rows=0')
    t('P9 assigned student sees none while it is a draft', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(f"update public.assignment_questions set snapshot_at = now() where id = {u('81')}"), S(B1, "select * from public.assignment_question_images")], 'rows=0')
    t('P10 owner sees own snapshot rows', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(A1, "select * from public.assignment_question_images")], 'rows=1')
    t('P11 other teacher sees none of the snapshot', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(A2, "select * from public.assignment_question_images")], 'rows=0')
    t('P12 the question cannot be deleted while assigned (existing FK), images go with a deleted question', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(f"delete from public.assignment_questions where id = {u('81')}"), PG(f"delete from public.questions where id = {u('f1')}"), PG("select count(*) from public.question_images")], 'val=0')
    # ---------- storage policy helpers ----------
    t('S1 upload path: own question, valid name', A1, 'authenticated', f"select private.owns_question_image_upload_path('{path(A1, F1, 7)}')", 'val=True')
    t('S2 upload path: someone else\'s question', A1, 'authenticated', f"select private.owns_question_image_upload_path('{A1}/{F2}/{IMG}7.png')", 'val=False')
    t('S3 upload path: other user folder', A2, 'authenticated', f"select private.owns_question_image_upload_path('{path(A1, F1, 7)}')", 'val=False')
    t('S4 upload path: svg extension', A1, 'authenticated', f"select private.owns_question_image_upload_path('{A1}/{F1}/{IMG}7.svg')", 'val=False')
    t('S5 upload path: extra folder', A1, 'authenticated', f"select private.owns_question_image_upload_path('{A1}/{F1}/x/{IMG}7.png')", 'val=False')
    t('S6 upload path: not a uuid file name', A1, 'authenticated', f"select private.owns_question_image_upload_path('{A1}/{F1}/../x.png')", 'val=False')
    t('S7 student may read a published snapshot file', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(B1, f"select private.student_sees_question_image('{path(A1, F1, 1)}')")], 'val=True')
    t('S8 student may not read a bank-only file', None, 'postgres', [S(A1, add(A1, F1, 1)), S(B1, f"select private.student_sees_question_image('{path(A1, F1, 1)}')")], 'val=False')
    t('S9 unassigned student may not read the file', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(B2, f"select private.student_sees_question_image('{path(A1, F1, 1)}')")], 'val=False')
    t('S10 a file still in the bank cannot be deleted', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, f"select private.question_image_deletable('{path(A1, F1, 1)}')")], 'val=False')
    t('S11 a removed, never-published file can be deleted', None, 'postgres', [S(A1, add(A1, F1, 1)), S(A1, "select public.remove_question_image((select id from public.question_images))"), S(A1, f"select private.question_image_deletable('{path(A1, F1, 1)}')")], 'val=True')
    t('S12 a removed file that a published assignment shows cannot be deleted', None, 'postgres', [S(A1, add(A1, F1, 1)), PG(PUBLISH), S(A1, "select public.remove_question_image((select id from public.question_images))"), S(A1, f"select private.question_image_deletable('{path(A1, F1, 1)}')")], 'val=False')
    t('S13 another teacher cannot delete my orphan file', None, 'postgres', [S(A2, f"select private.question_image_deletable('{path(A1, F1, 4)}')")], 'val=False')
    # ---------- registry / existing objects untouched ----------
    t('M1 registry row', None, 'postgres', "select name from private.applied_migrations where version = '20261213000100'", 'val=question_images')
    t('M2 bucket is private with the 3 types', None, 'postgres', "select public::text || ':' || file_size_limit || ':' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'question-images'", 'val=false:5242880:image/png,image/jpeg,image/webp')
    r.run(T); r.finish()

def rollback_check():
    r = Runner(); r.apply(os.path.join(ROOT, 'M7_migration.sql'), os.path.join(ROOT, 'M7_rollback.sql'))
    r.cur.execute("""select (select count(*) from pg_class where relname in ('question_images','assignment_question_images'))
      + (select count(*) from pg_proc where proname in ('add_question_image','update_question_image','remove_question_image','snapshot_question_images',
         'student_sees_aq','owns_question_image_upload_path','student_sees_question_image','question_image_deletable'))
      + (select count(*) from pg_trigger where tgname = 'assignment_questions_snapshot_images')
      + (select count(*) from private.applied_migrations where version = '20261213000100')""")
    left = r.cur.fetchone()[0]; r.c.rollback(); print('rollback leftovers:', left); return left == 0

if __name__ == '__main__':
    ok = rollback_check()
    if not ok: sys.exit(1)
    runbook()
