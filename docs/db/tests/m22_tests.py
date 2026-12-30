"""Local tests for M22 (Web Push devices + chat_push_targets). Runs against the LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
(M21 needs a realtime stub and M22 does not depend on it, so the replica is built without both and M22 is applied here.)
Run:  python3 -I docs/db/tests/m22_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

D = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261230000200_push_subscriptions.sql')
ROLLBACK = os.path.join(os.path.dirname(__file__), '..', 'rollback', '20261230000200_push_subscriptions_rollback.sql')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
T1, T2, S1, S2, S3 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2', 'b3'))
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
SR = lambda sql: ('service_role', None, sql)
K = 'BKeyKeyKeyKeyKeyKeyKeyKeyKeyKeyKeyKeyKey'   # 40 chars, stands for p256dh
A = 'authAuthAuth'                                # 12 chars
def SAVE(ep): return f"select public.save_push_subscription('https://push.example/{ep}', '{K}', '{A}', 'test ua')"
def MSG(mid, thread, author, age="0 minutes"): return PG(f"insert into public.chat_messages (id, thread_id, author_id, body, created_at) values ({u(mid)}, {u(thread)}, '{author}', 'secret text', now() - interval '{age}')")
def TARGETS(mid, author): return f"select public.chat_push_targets({u(mid)}, '{author}')"
def ENDPOINTS(mid, author): return SR(f"select coalesce(string_agg(right(e->>'endpoint', 2) || ':' || (e->>'role'), ',' order by e->>'endpoint'), '-') from jsonb_array_elements(coalesce(({TARGETS(mid, author)})->'subs', '[]')) e")

def build(r):
    r.apply(MIG)
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')}),({u('b3')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    update public.profiles set full_name = 'Teacher One' where id = {u('a1')};
    update public.profiles set full_name = 'Student One' where id = {u('b1')};
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1');
    insert into public.classes (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'Class K1');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')}),({u('c1')},{u('b3')});
    insert into public.class_students (class_id, course_id, student_id) values ({u('e1')},{u('c1')},{u('b1')}),({u('e1')},{u('c1')},{u('b2')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b3')},'archived');
    insert into public.chat_threads (id, kind, teacher_id, student_id) values ({u('f1')},'direct',{u('a1')},{u('b1')}),({u('f3')},'direct',{u('a1')},{u('b3')});
    insert into public.chat_threads (id, kind, teacher_id, class_id) values ({u('f2')},'class',{u('a1')},{u('e1')});
    insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values
      ('https://push.example/t1', {u('a1')}, '{K}', '{A}'), ('https://push.example/s1', {u('b1')}, '{K}', '{A}'),
      ('https://push.example/s2', {u('b2')}, '{K}', '{A}'), ('https://push.example/s3', {u('b3')}, '{K}', '{A}'),
      ('https://push.example/t2', {u('a2')}, '{K}', '{A}');
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # saving and removing a device
    t('S1 student saves a device', S1, 'authenticated', SAVE('new1'), 'json={"ok": true}')
    t('S2 saved row belongs to the caller', None, 'postgres', [S(S1, SAVE('new1')), PG(f"select user_id::text from public.push_subscriptions where endpoint = 'https://push.example/new1'")], f'val={S1}')
    t('S3 same device, another user signs in: moves', None, 'postgres', [S(S1, SAVE('new1')), S(S2, SAVE('new1')), PG("select user_id::text || count(*) over () from public.push_subscriptions where endpoint = 'https://push.example/new1'")], f'val={S2}1')
    t('S4 not https: refused', S1, 'authenticated', "select public.save_push_subscription('http://push.example/x', 'BKeyKeyKeyKeyKeyKeyKeyKey', 'authAuthAuth')", 'json={"ok": false, "reason": "invalid_input"}')
    t('S5 short key: refused', S1, 'authenticated', "select public.save_push_subscription('https://push.example/x', 'short', 'authAuthAuth')", 'json={"ok": false, "reason": "invalid_input"}')
    t('S6 anon cannot save', None, 'postgres', [('anon', None, SAVE('x'))], 'err=42501:')
    t('S7 at most 10 devices per user', None, 'postgres', [S(S1, f"select count(*) from generate_series(1, 12) g, lateral (select public.save_push_subscription('https://push.example/m' || g, '{K}', '{A}')) x"),
        PG(f"select count(*)::text from public.push_subscriptions where user_id = '{S1}'")], 'val=10')
    t('S8 remove own device', None, 'postgres', [S(S1, "select public.remove_push_subscription('https://push.example/s1')"), PG("select count(*)::text from public.push_subscriptions where endpoint = 'https://push.example/s1'")], 'val=0')
    t('S9 cannot remove someone else\'s device', None, 'postgres', [S(S2, "select public.remove_push_subscription('https://push.example/s1')"), PG("select count(*)::text from public.push_subscriptions where endpoint = 'https://push.example/s1'")], 'val=1')
    t('S10 clients cannot read the table', S1, 'authenticated', "select * from public.push_subscriptions", 'err=42501:')
    t('S11 clients cannot write the table', S1, 'authenticated', f"insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values ('https://x.example/1', '{S1}', '{K}', '{A}')", 'err=42501:')
    # who gets the push
    t('P1 teacher writes in direct chat: student only', None, 'postgres', [MSG('91', 'f1', T1), ENDPOINTS('91', T1)], 'val=s1:student')
    t('P2 student writes in direct chat: teacher only', None, 'postgres', [MSG('92', 'f1', S1), ENDPOINTS('92', S1)], 'val=t1:teacher')
    t('P3 class chat: teacher + other members, not the author, not outsiders', None, 'postgres', [MSG('93', 'f2', S1), ENDPOINTS('93', S1)], 'val=s2:student,t1:teacher')
    t('P4 archived teacher-student link: nobody', None, 'postgres', [MSG('94', 'f3', T1), ENDPOINTS('94', T1)], 'val=-')
    t('P5 second call for the same message: nothing', None, 'postgres', [MSG('95', 'f1', T1), SR(TARGETS('95', T1)), ENDPOINTS('95', T1)], 'val=-')
    t('P6 caller is not the author: null', None, 'postgres', [MSG('96', 'f1', T1), SR(TARGETS('96', S1) + " is null")], 'val=True')
    t('P7 old message (5 min): null', None, 'postgres', [MSG('97', 'f1', T1, '5 minutes'), SR(TARGETS('97', T1) + " is null")], 'val=True')
    t('P8 deleted message: null', None, 'postgres', [MSG('98', 'f1', T1), PG(f"update public.chat_messages set deleted_at = now() where id = {u('98')}"), SR(TARGETS('98', T1) + " is null")], 'val=True')
    t('P9 unknown message: null', None, 'postgres', [SR(TARGETS('99', T1) + " is null")], 'val=True')
    t('P10 result has names, no message text', None, 'postgres', [MSG('9a', 'f2', S1), SR(f"select (x->>'author_name') || '|' || (x->>'class_title') || '|' || (x::text like '%secret%')::text from ({TARGETS('9a', S1)}) as q(x)")], 'val=Student One|Class K1|false')
    t('P11 direct chat result: no class title', None, 'postgres', [MSG('9b', 'f1', T1), SR(f"select (x->>'author_name') || '|' || coalesce(x->>'class_title', '-') || '|' || (x->>'kind') from ({TARGETS('9b', T1)}) as q(x)")], 'val=Teacher One|-|direct')
    t('P12 students cannot call chat_push_targets', None, 'postgres', [MSG('9c', 'f1', S1), S(S1, TARGETS('9c', S1))], 'err=42501:')
    t('P13 anon cannot call chat_push_targets', None, 'postgres', [MSG('9d', 'f1', S1), ('anon', None, TARGETS('9d', S1))], 'err=42501:')
    t('P14 service role may delete gone devices', None, 'postgres', [SR("delete from public.push_subscriptions where endpoint = 'https://push.example/s2'"), PG("select count(*)::text from public.push_subscriptions where endpoint = 'https://push.example/s2'")], 'val=0')
    t('P15 student who left the class: no push', None, 'postgres', [PG(f"delete from public.class_students where student_id = '{S2}'"), MSG('9e', 'f2', T1), ENDPOINTS('9e', T1)], 'val=s1:student')
    t('P16 sent log cleans itself after 2 days', None, 'postgres', [MSG('9f', 'f1', T1), PG(f"insert into private.push_sent (message_id, sent_at) values ({u('9f')}, now() - interval '3 days')"),
        MSG('90', 'f1', T1), SR(TARGETS('90', T1)), PG(f"select count(*)::text from private.push_sent where message_id = {u('9f')}")], 'val=0')
    t('P17 deleting a user removes their devices', None, 'postgres', [PG(f"delete from auth.users where id = '{T2}'"), PG("select count(*)::text from public.push_subscriptions where endpoint = 'https://push.example/t2'")], 'val=0')
    t('D1 ledger row written', None, 'postgres', [PG("select count(*)::text from private.applied_migrations where version = '20261230000200'")], 'val=1')
    t('D2 existing chat functions untouched (send still works)', None, 'postgres', [S(S1, f"select public.send_chat_message({u('f1')}, 'hi')")], 'json={"ok": true}')
    r.run(T)
    r.run([('RB1 rollback removes every M22 object', None, 'postgres', [PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select ((select count(*) from pg_proc where proname in ('save_push_subscription','remove_push_subscription','chat_push_targets')) + (select count(*) from pg_class where relname in ('push_subscriptions','push_sent')) + (select count(*) from private.applied_migrations where version = '20261230000200'))::text")], 'val=0')])
    r.finish()

if __name__ == '__main__':
    main()
