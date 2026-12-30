"""Local tests for M26 (mute phone notifications for a class chat). Runs against the LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
(M21 needs a realtime stub and M23 does not depend on it, so the replica is built without both and M23 is applied here.)
Run:  python3 -I docs/db/tests/m26_tests.py   (applies M23 and M26)"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

D = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261230000300_push_subscriptions.sql')
MIG25 = os.path.join(D, '20261230000600_chat_notify_off.sql')
ROLLBACK = os.path.join(os.path.dirname(__file__), '..', 'rollback', '20261230000600_chat_notify_off_rollback.sql')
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
    r.apply(MIG, MIG25)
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
    F1, F2 = f'{P}f1', f'{P}f2'
    STATE = lambda th: f"select public.chat_notify_state('{th}')"
    SET = lambda th, v: f"select public.set_chat_notify('{th}', {v})"
    t('N1 class chat: can mute, not muted', S1, 'authenticated', STATE(F2), 'json={"ok": true, "can_mute": true, "muted": false}')
    t('N2 personal chat cannot be muted (state)', S1, 'authenticated', STATE(F1), 'json={"ok": true, "can_mute": false, "muted": false}')
    t('N3 personal chat cannot be muted (set)', S1, 'authenticated', SET(F1, 'true'), 'json={"ok": false, "reason": "not_class"}')
    t('N4 teacher cannot mute personal chat either', T1, 'authenticated', SET(F1, 'true'), 'json={"ok": false, "reason": "not_class"}')
    t('N5 student mutes the class chat', None, 'postgres', [S(S1, SET(F2, 'true')), S(S1, STATE(F2))], 'json={"muted": true}')
    t('N6 muting is per user', None, 'postgres', [S(S1, SET(F2, 'true')), S(S2, STATE(F2))], 'json={"muted": false}')
    t('N7 unmute', None, 'postgres', [S(S1, SET(F2, 'true')), S(S1, SET(F2, 'false')), S(S1, STATE(F2))], 'json={"muted": false}')
    t('N8 outsider: not found', S3, 'authenticated', SET(F2, 'true'), 'err=P0002:')
    t('N9 anon cannot call', None, 'postgres', [('anon', None, STATE(F2))], 'err=42501:')
    t('N10 clients cannot read the table', S1, 'authenticated', "select * from public.chat_notify_off", 'err=42501:')
    t('P1 muted student gets no push from the class', None, 'postgres', [S(S2, SET(F2, 'true')), MSG('93', 'f2', S1), ENDPOINTS('93', S1)], 'val=t1:teacher')
    t('P2 muted teacher gets no push from the class', None, 'postgres', [S(T1, SET(F2, 'true')), MSG('94', 'f2', S1), ENDPOINTS('94', S1)], 'val=s2:student')
    t('P3 class mute does not touch the personal chat', None, 'postgres', [S(S1, SET(F2, 'true')), MSG('95', 'f1', T1), ENDPOINTS('95', T1)], 'val=s1:student')
    t('P4 nobody muted: everyone as before', None, 'postgres', [MSG('96', 'f2', S1), ENDPOINTS('96', S1)], 'val=s2:student,t1:teacher')
    t('P5 still once per message', None, 'postgres', [MSG('97', 'f1', T1), SR(TARGETS('97', T1)), ENDPOINTS('97', T1)], 'val=-')
    t('P6 students still cannot call chat_push_targets', None, 'postgres', [MSG('98', 'f1', S1), S(S1, TARGETS('98', S1))], 'err=42501:')
    t('D1 ledger', None, 'postgres', [PG("select count(*)::text from private.applied_migrations where version = '20261230000600'")], 'val=1')
    r.run(T)
    r.run([('RB1 rollback: mute objects gone, chat_push_targets back to M23 (no mute check)', None, 'postgres', [
        PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select ((select count(*) from pg_proc where proname in ('set_chat_notify','chat_notify_state')) + (select count(*) from pg_class where relname = 'chat_notify_off') + (select count(*) from private.applied_migrations where version = '20261230000600') + (select count(*) from pg_proc where proname = 'chat_push_targets' and prosrc like '%chat_notify_off%'))::text")], 'val=0')])
    r.finish()

if __name__ == '__main__':
    main()
