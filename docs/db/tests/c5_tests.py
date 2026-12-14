"""Local tests for C5 (board notifications). Runs against the LOCAL replica only. Run: python3 -I docs/db/tests/c5_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2, B3 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2', 'b3'))
K1, K3 = f'{P}e1', f'{P}e3'                        # owned by A1; K1 has B1 and B3, K3 has B2
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
POST = f"select public.create_class_post('{K1}', 'מבחן ביום ראשון')"
PID = f"create temp table _p as select id from public.class_posts where class_id = {u('e1')}; grant select on _p to authenticated"
NOTIFY = "select public.notify_class_post((select id from _p))"

def build(r):
    r.apply(os.path.join(ROOT, 'C5_migration.sql'))
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')}),({u('b3')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')}),({u('c1')},{u('b3')});
    insert into public.classes (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'k1'),({u('e3')},{u('a1')},{u('c1')},'k3');
    insert into public.class_students (class_id, course_id, student_id) values ({u('e1')},{u('c1')},{u('b1')}),({u('e1')},{u('c1')},{u('b3')}),({u('e3')},{u('c1')},{u('b2')});
    """)

def runbook():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    base = [S(A1, POST), PG(PID)]
    t('N1 a post alone sends nothing', None, 'postgres', [S(A1, POST), PG("select count(*) from public.board_notifications")], 'val=0')
    t('N2 notify sends one per student of the class', None, 'postgres', base + [S(A1, NOTIFY)], 'json={"ok": true, "sent": 2}')
    t('N3 notifying twice sends nothing new', None, 'postgres', base + [S(A1, NOTIFY), S(A1, NOTIFY)], 'json={"ok": true, "sent": 0}')
    t('N4 another teacher cannot notify', None, 'postgres', base + [S(A2, NOTIFY)], 'err=P0002:Post not found')
    t('N5 a student cannot notify', None, 'postgres', base + [S(B1, NOTIFY)], 'err=P0002:Post not found')
    t('N6 anon cannot call', None, 'postgres', base + [('anon', None, NOTIFY)], 'err=42501:')
    t('N7 direct insert not allowed', B1, 'authenticated', f"insert into public.board_notifications (recipient_id, class_id, post_id) values ('{B1}', '{K1}', '{K1}')", 'err=42501:')
    # ---------- reading ----------
    t('R1 the student sees their notification', None, 'postgres', base + [S(A1, NOTIFY), S(B1, "select jsonb_array_length(public.my_board_notifications())")], 'val=1')
    t('R2 the notification carries the class and an excerpt', None, 'postgres', base + [S(A1, NOTIFY), S(B1, "select (public.my_board_notifications()->0->>'class_title') || '|' || (public.my_board_notifications()->0->>'excerpt')")], 'val=k1|מבחן ביום ראשון')
    t('R3 a student of another class gets none', None, 'postgres', base + [S(A1, NOTIFY), S(B2, "select jsonb_array_length(public.my_board_notifications())")], 'val=0')
    t('R4 direct select shows only my rows', None, 'postgres', base + [S(A1, NOTIFY), S(B1, "select count(*) from public.board_notifications")], 'val=1')
    t('R5 the teacher sees no student rows', None, 'postgres', base + [S(A1, NOTIFY), S(A1, "select count(*) from public.board_notifications")], 'val=0')
    t('R6 mark as read hides it from the unread list', None, 'postgres', base + [S(A1, NOTIFY), S(B1, "update public.board_notifications set read_at = now()"), S(B1, "select jsonb_array_length(public.my_board_notifications())")], 'val=0')
    t('R7 cannot change anything but read_at', None, 'postgres', base + [S(A1, NOTIFY), S(B1, f"update public.board_notifications set recipient_id = '{B3}'")], 'err=42501:')
    t('R8 a student removed from the class no longer sees it', None, 'postgres', base + [S(A1, NOTIFY), PG(f"delete from public.class_students where student_id = {u('b1')}"), S(B1, "select count(*) from public.board_notifications")], 'val=0')
    t('R9 cannot mark another student\'s row', None, 'postgres', base + [S(A1, NOTIFY), S(B1, "update public.board_notifications set read_at = now()"), PG(f"select count(*) from public.board_notifications where read_at is not null and recipient_id = {u('b3')}")], 'val=0')
    # ---------- deletes (existing functions) ----------
    t('D1 deleting the post removes its notifications', None, 'postgres', base + [S(A1, NOTIFY), S(A1, "select public.delete_class_post((select id from _p))"), PG("select count(*) from public.board_notifications")], 'val=0')
    t('D2 deleting the class removes them', None, 'postgres', base + [S(A1, NOTIFY), S(A1, f"select public.delete_class('{K1}')"), PG("select count(*) from public.board_notifications")], 'val=0')
    t('X1 the existing notifications table is unchanged', None, 'postgres', "select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_event_type_check'", "val=CHECK ((event_type = ANY (ARRAY['submission_received'::text, 'feedback_available'::text, 'returned_for_revision'::text])))")
    t('M1 registry row', None, 'postgres', "select name from private.applied_migrations where version = '20261214000500'", 'val=board_notifications')
    r.run(T); r.finish()

def rollback_check():
    r = Runner(); r.apply(os.path.join(ROOT, 'C5_migration.sql'), os.path.join(ROOT, 'C5_rollback.sql'))
    r.cur.execute("""select (select count(*) from pg_class where relname = 'board_notifications')
      + (select count(*) from pg_proc where proname in ('notify_class_post','my_board_notifications','in_class_now'))
      + (select count(*) from private.applied_migrations where version = '20261214000500')""")
    left = r.cur.fetchone()[0]; r.c.rollback(); print('rollback leftovers:', left); return left == 0

if __name__ == '__main__':
    ok = rollback_check()
    if not ok: sys.exit(1)
    runbook()
