"""Local tests for M12 (personal class per private student). LOCAL replica only.
Run: STOP_BEFORE=20261215000200 bash docs/db/replica/build.sh && python3 -I docs/db/tests/m12_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2, B3, B4, B5 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2', 'b3', 'b4', 'b5'))
C1, C2, D1, E1, E2 = (f'{P}{x}' for x in ('c1', 'c2', 'd1', 'e1', 'e2'))
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
ENS = lambda sid, course=C1: f"select public.ensure_personal_class('{course}', '{sid}')"
PCLS = lambda sid: f"(select id from public.classes where kind = 'personal' and personal_student_id = '{sid}')"

# TeacherApp objects are not in the replica (its migrations are skipped): minimal local stand-ins for ta_link_group only.
TA_STUB = """
create schema if not exists teacherapp;
create table if not exists teacherapp.study_groups (id uuid primary key, name text not null, archived_at timestamptz);
create table if not exists private.ta_group_links (class_id uuid primary key references public.classes(id) on delete cascade,
  ta_group_id uuid unique not null, owner_id uuid not null);
create or replace function private.is_ta_owner() returns boolean language sql as 'select true';
grant usage on schema teacherapp to authenticated;
"""

def fixtures(r):
    r.fixtures(TA_STUB + f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')}),({u('b3')}),({u('b4')}),({u('b5')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    update public.profiles set full_name = 'נועה כהן' where id = {u('b1')};
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2'),({u('c3')},{u('a1')},'c3');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')}),({u('c1')},{u('b3')}),
      ({u('c1')},{u('b5')}),({u('c2')},{u('b1')}),({u('c3')},{u('b1')});
    insert into public.classes (id, owner_id, course_id, title) values ({u('d1')},{u('a1')},{u('c1')},'k1');
    -- b1 private (c1, c3), b2 in class d1, b3 enrolled but archived, b4 not enrolled, b5 private
    insert into public.class_students (class_id, course_id, student_id) values ({u('d1')},{u('c1')},{u('b2')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b2')},'active'),
      ({u('a1')},{u('b3')},'archived'),({u('a1')},{u('b4')},'active'),({u('a1')},{u('b5')},'active'),({u('a2')},{u('b1')},'active');
    insert into public.assignments (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'old'),({u('e2')},{u('a1')},{u('c1')},'new');
    insert into public.assignment_students (assignment_id, student_id) values ({u('e1')},{u('b1')});
    insert into teacherapp.study_groups (id, name) values ({u('f1')},'ta group');
    grant select on teacherapp.study_groups to authenticated;
    """)

def runbook():
    r = Runner(); r.apply(os.path.join(ROOT, 'M12_migration.sql')); fixtures(r); T = []
    t = lambda *a: T.append(a)
    # ---------- schema ----------
    t('S1 existing class is kind=class', None, 'postgres', f"select kind from public.classes where id = {u('d1')}", 'val=class')
    t('S2 personal needs a student', None, 'postgres', f"insert into public.classes (owner_id, course_id, title, kind) values ({u('a1')},{u('c1')},'x','personal')", 'err=23514:classes_personal_student_check')
    t('S3 a class cannot name a student', None, 'postgres', f"insert into public.classes (owner_id, course_id, title, personal_student_id) values ({u('a1')},{u('c1')},'x',{u('b1')})", 'err=23514:classes_personal_student_check')
    t('S4 bad kind', None, 'postgres', f"insert into public.classes (owner_id, course_id, title, kind) values ({u('a1')},{u('c1')},'x','group')", 'err=23514:classes_kind_check')
    t('S5 one personal class per student per course', None, 'postgres',
      [S(A1, ENS(B1)), PG(f"insert into public.classes (owner_id, course_id, title, kind, personal_student_id) values ({u('a1')},{u('c1')},'x','personal',{u('b1')})")],
      'err=23505:classes_one_personal_per_student')
    t('S6 client cannot write classes', A1, 'authenticated', f"insert into public.classes (owner_id, course_id, title) values ('{A1}','{C1}','x')", 'err=42501:')
    # ---------- ensure_personal_class ----------
    t('E1 opens a personal class', None, 'postgres', [S(A1, ENS(B1)), PG(f"select kind || '|' || title || '|' || join_requires_approval from public.classes where personal_student_id = {u('b1')}")], 'val=personal|נועה כהן|true')
    t('E2 the student is its only member', None, 'postgres', [S(A1, ENS(B1)), PG(f"select count(*) from public.class_students where class_id = {PCLS(B1)} and student_id = {u('b1')}")], 'val=1')
    t('E3 calling twice returns the same class', None, 'postgres', [S(A1, ENS(B1)), S(A1, f"select ({ENS(B1)[7:]})->>'class_id' = {PCLS(B1)}::text")], 'val=True')
    t('E4 still one class after two calls', None, 'postgres', [S(A1, ENS(B1)), S(A1, ENS(B1)), PG("select count(*) from public.classes where kind = 'personal'")], 'val=1')
    t('E5 student in a class is refused', A1, 'authenticated', ENS(B2), 'json={"ok": false, "reason": "in_class"}')
    t('E6 archived student refused', A1, 'authenticated', ENS(B3), 'json={"ok": false, "reason": "not_my_student"}')
    t('E7 not enrolled refused', A1, 'authenticated', ENS(B4), 'json={"ok": false, "reason": "not_enrolled"}')
    t('E8 another teacher\'s course refused', A1, 'authenticated', ENS(B1, C2), 'err=P0002:Course not found')
    t('E9 a student cannot call', B1, 'authenticated', ENS(B1), 'err=42501:Not allowed')
    t('E10 anon cannot call', None, 'anon', ENS(B1), 'err=42501:')
    t('E11 old assignment of the student is linked to the page', None, 'postgres', [S(A1, ENS(B1)), PG(f"select count(*) from public.assignment_classes where class_id = {PCLS(B1)} and assignment_id = {u('e1')}")], 'val=1')
    t('E12 an assignment the student does not have is not linked', None, 'postgres', [S(A1, ENS(B1)), PG(f"select count(*) from public.assignment_classes where assignment_id = {u('e2')}")], 'val=0')
    t('E13 a second course gives a second personal class', None, 'postgres', [S(A1, ENS(B1)), S(A1, ENS(B1, f'{P}c3')), PG(f"select count(*) from public.classes where personal_student_id = {u('b1')}")], 'val=2')
    t('E14 moved to a class and back: same personal class comes back', None, 'postgres',
      [S(A1, ENS(B1)), PG(f"create temp table _k as select {PCLS(B1)} as id"), S(A1, f"select public.set_class_member('{D1}', '{B1}', true)"),
       S(A1, f"select public.set_class_member('{D1}', '{B1}', false)"), S(A1, ENS(B1)),
       PG(f"select (select count(*) from public.classes where kind = 'personal') || '|' || exists (select 1 from public.class_students cs join _k on cs.class_id = _k.id where cs.student_id = {u('b1')})")], 'val=1|true')
    t('E15 archived course refused', None, 'postgres', [PG(f"update public.courses set is_archived = true where id = {u('c1')}"), S(A1, ENS(B1))], 'err=P0002:Course not found')
    # ---------- what the student sees ----------
    t('V1 my_classes shows kind personal', None, 'postgres', [S(A1, ENS(B1)), S(B1, "select public.my_classes()->0->>'kind'")], 'val=personal')
    t('V2 my_classes of a class student shows kind class', B2, 'authenticated', "select public.my_classes()->0->>'kind'", 'val=class')
    t('V3 the student reads their personal class', None, 'postgres', [S(A1, ENS(B1)), S(B1, "select count(*) from public.classes")], 'val=1')
    t('V4 another student does not see it', None, 'postgres', [S(A1, ENS(B1)), S(B5, "select count(*) from public.classes")], 'val=0')
    t('V5 another teacher does not see it', None, 'postgres', [S(A1, ENS(B1)), S(A2, "select count(*) from public.classes where kind = 'personal'")], 'val=0')
    t('V6 board notification carries kind', None, 'postgres',
      [S(A1, ENS(B1)), S(A1, f"select public.create_class_post({PCLS(B1)}, 'שלום')"), PG("create temp table _p as select id from public.class_posts; grant select on _p to authenticated"), S(A1, "select public.notify_class_post((select id from _p))"),
       S(B1, "select public.my_board_notifications()->0->>'kind'")], 'val=personal')
    # ---------- lessons (topic status on the personal class opens lessons, as for a class) ----------
    t('L1 topic status can be set on a personal class', None, 'postgres',
      [S(A1, ENS(B1)), PG(f"insert into public.topics (id, course_id, title) values ({u('99')},{u('c1')},'t')"),
       S(A1, f"select public.set_topic_status({PCLS(B1)}, '{P}99', 'learning')"), PG("select count(*) from public.topic_study_status")], 'val=1')
    # ---------- recipients ----------
    AR = lambda cls, prv: f"select public.assign_recipients('{E2}', {cls}, {prv})"
    t('R1 a private student with a personal class is a private recipient', None, 'postgres', [S(A1, ENS(B1)), S(A1, AR("'{}'", f"array['{B1}']::uuid[]"))], 'json={"ok": true, "students_added": 1}')
    t('R2 ... and the assignment appears on their page', None, 'postgres', [S(A1, ENS(B1)), S(A1, AR("'{}'", f"array['{B1}']::uuid[]")), PG(f"select count(*) from public.assignment_classes where assignment_id = {u('e2')} and class_id = {PCLS(B1)}")], 'val=1')
    t('R3 a private student without a personal class still works', A1, 'authenticated', AR("'{}'", f"array['{B5}']::uuid[]"), 'json={"ok": true, "students_added": 1}')
    t('R4 ... and nothing is linked', None, 'postgres', [S(A1, AR("'{}'", f"array['{B5}']::uuid[]")), PG(f"select count(*) from public.assignment_classes where assignment_id = {u('e2')}")], 'val=0')
    t('R5 a class student is not private', A1, 'authenticated', AR("'{}'", f"array['{B2}']::uuid[]"), 'json={"ok": false, "reason": "not_private_student"}')
    t('R6 a personal class is not a class recipient', None, 'postgres', [S(A1, ENS(B1)), S(A1, AR(f"array[{PCLS(B1)}]", "'{}'"))], 'json={"ok": false, "reason": "class_not_in_course"}')
    t('R7 a regular class still works', A1, 'authenticated', AR(f"array['{D1}']::uuid[]", "'{}'"), 'json={"ok": true, "students_added": 1}')
    # ---------- no joining, no roster moves, no TeacherApp ----------
    t('J1 no join link for a personal class', None, 'postgres', [S(A1, ENS(B1)), S(A1, f"select public.create_join_link({PCLS(B1)})")], 'err=P0002:Class not found')
    t('J2 join link for a class still works', A1, 'authenticated', f"select (public.create_join_link('{D1}') ? 'token')::text", 'val=true')
    t('J3 enrol into a personal class is refused', None, 'postgres', [S(A1, ENS(B1)), PG(f"select private.enroll_into_class({PCLS(B1)}, {u('b5')})")], 'val=invalid')
    t('J4 enrol into a class still works', None, 'postgres', [PG(f"select coalesce(private.enroll_into_class({u('d1')}, {u('b5')}), 'ok')")], 'val=ok')
    t('M1 nobody is added to a personal class', None, 'postgres', [S(A1, ENS(B1)), S(A1, f"select public.set_class_member({PCLS(B1)}, '{B5}', true)")], 'err=P0002:Class not found')
    t('M2 the student is not removed from it here', None, 'postgres', [S(A1, ENS(B1)), S(A1, f"select public.set_class_member({PCLS(B1)}, '{B1}', false)")], 'err=P0002:Class not found')
    t('M3 moving a private student into a class works (they stop being private)', None, 'postgres',
      [S(A1, ENS(B1)), S(A1, f"select public.set_class_member('{D1}', '{B1}', true)"), S(A1, ENS(B1))], 'json={"ok": false, "reason": "in_class"}')
    t('T1 a personal class cannot be linked to TeacherApp', None, 'postgres', [S(A1, ENS(B1)), S(A1, f"select public.ta_link_group('{C1}', '{P}f1', {PCLS(B1)})")], 'err=P0002:Class not found')
    t('T2 a class can still be linked', A1, 'authenticated', f"select public.ta_link_group('{C1}', '{P}f1', '{D1}')", 'json={"ok": true}')
    # ---------- delete ----------
    t('D1 the teacher can delete a personal class', None, 'postgres', [S(A1, ENS(B1)), S(A1, f"select public.delete_class({PCLS(B1)})"), PG("select count(*) from public.classes where kind = 'personal'")], 'val=0')
    t('X1 registry row', None, 'postgres', "select name from private.applied_migrations where version = '20261215000200'", 'val=personal_class')
    t('X2 running twice is refused', None, 'postgres', "do $$ begin if exists (select 1 from private.applied_migrations where version = '20261215000200') then raise exception 'M12 already applied'; end if; end $$", 'err=P0001:M12 already applied')
    r.run(T); r.finish()

def rollback_check():
    r = Runner(); r.fixtures(TA_STUB)
    r.cur.execute("""create temp table _before as select p.proname, md5(regexp_replace(p.prosrc, '\\s', '', 'g')) h from pg_proc p
      where p.proname in ('my_classes','assign_recipients','create_join_link','set_class_member','ta_link_group','my_board_notifications','enroll_into_class')""")
    r.cur.execute("select count(*) from _before"); nb = r.cur.fetchone()[0]
    r.apply(os.path.join(ROOT, 'M12_migration.sql'), os.path.join(ROOT, 'M12_rollback.sql'))
    r.cur.execute("""select (select count(*) from information_schema.columns where table_name = 'classes' and column_name in ('kind','personal_student_id'))
      + (select count(*) from pg_proc where proname = 'ensure_personal_class')
      + (select count(*) from private.applied_migrations where version = '20261215000200')
      + (select count(*) from _before b join pg_proc p on p.proname = b.proname where md5(regexp_replace(p.prosrc, '\\s', '', 'g')) <> b.h)""")
    left = r.cur.fetchone()[0]; r.c.rollback(); print('functions compared:', nb, '| rollback leftovers:', left); return left == 0 and nb == 6

def rollback_refuses_with_data():
    r = Runner(); r.fixtures(TA_STUB); r.apply(os.path.join(ROOT, 'M12_migration.sql'))
    r.cur.execute("insert into auth.users (id) values (%s),(%s)", (A1, B1))
    r.cur.execute("update public.profiles set role = 'teacher' where id = %s", (A1,))
    r.cur.execute("insert into public.courses (id, owner_id, title) values (%s, %s, 'c')", (C1, A1))
    r.cur.execute("insert into public.classes (owner_id, course_id, title, kind, personal_student_id) values (%s, %s, 'p', 'personal', %s)", (A1, C1, B1))
    try:
        r.apply(os.path.join(ROOT, 'M12_rollback.sql')); ok = False
    except Exception as e:
        ok = 'rollback refused' in str(e)
    r.c.rollback(); print('rollback refuses while personal classes exist:', ok); return ok

if __name__ == '__main__':
    if not rollback_check() or not rollback_refuses_with_data(): sys.exit(1)
    runbook()
