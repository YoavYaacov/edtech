"""Local tests for M20 (realtime pings: DB broadcast to private channels). Runs against the LOCAL replica only.
Build first (without M20):  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m20_tests.py
The replica has no realtime schema, so this file adds a stub with the same shape as live (messages table with RLS,
realtime.topic(), and realtime.send copied from live 29.12.2026, which swallows its own errors)."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

D = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261230000100_realtime_pings.sql')
ROLLBACK = os.path.join(os.path.dirname(__file__), '..', 'rollback', '20261230000100_realtime_pings_rollback.sql')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
T1, T2, S1, S2, S3 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2', 'b3'))
K1, K2, KP = (f'{P}{x}' for x in ('e1', 'e2', 'e9'))      # class of T1 with S1, class of T2 with S2, personal class of S3
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
SENT = "select coalesce(string_agg(topic || '>' || (payload->>'k') || coalesce('/' || right(payload->>'t', 2), '') || coalesce('/' || right(payload->>'a', 2), ''), ',' order by topic, payload->>'k'), '-') from realtime.messages"
CLEAR = PG("delete from realtime.messages; select set_config('hevanti.rt_sent', '', true)")  # also forget what this transaction already sent
def LISTEN(topic): return f"select private.rt_can_listen('{topic}')::text"

STUB = """
create schema if not exists realtime;
create table if not exists realtime.messages (id uuid primary key default gen_random_uuid(), topic text not null, extension text not null,
  payload jsonb, event text, private boolean default false, inserted_at timestamptz default now());
alter table realtime.messages enable row level security;
grant usage on schema realtime to anon, authenticated;
grant select, insert, update on realtime.messages to anon, authenticated;
create or replace function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '')::text $$;
CREATE OR REPLACE FUNCTION realtime.send(payload jsonb, event text, topic text, private boolean DEFAULT true)
 RETURNS void LANGUAGE plpgsql AS $function$
DECLARE generated_id uuid; final_payload jsonb;
BEGIN
  BEGIN
    generated_id := gen_random_uuid();
    IF jsonb_typeof(payload) <> 'object' OR payload ? 'id' THEN final_payload := payload;
    ELSE final_payload := jsonb_set(payload, '{id}', to_jsonb(generated_id)); END IF;
    EXECUTE format('SET LOCAL realtime.topic TO %L', topic);
    INSERT INTO realtime.messages (id, payload, event, topic, private, extension)
    VALUES (generated_id, final_payload, event, topic, private, 'broadcast');
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'WarnSendingBroadcastMessage: %', SQLERRM;
  END;
END; $function$;
grant usage on schema private to authenticated;
"""

def build(r):
    r.fixtures(STUB)
    r.apply(MIG)
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')}),({u('b3')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2');
    insert into public.classes (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'k1'),({u('e2')},{u('a2')},{u('c2')},'k2');
    insert into public.classes (id, owner_id, course_id, title, kind, personal_student_id) values ({u('e9')},{u('a1')},{u('c1')},'p','personal',{u('b3')});
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c2')},{u('b2')}),({u('c1')},{u('b3')});
    insert into public.class_students (class_id, course_id, student_id) values ({u('e1')},{u('c1')},{u('b1')}),({u('e2')},{u('c2')},{u('b2')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active');
    insert into public.chat_threads (id, kind, teacher_id, student_id) values ({u('f1')},'direct',{u('a1')},{u('b1')});
    insert into public.chat_threads (id, kind, teacher_id, class_id) values ({u('f2')},'class',{u('a1')},{u('e1')});
    insert into public.assignments (id, owner_id, course_id, title, status) values ({u('91')},{u('a1')},{u('c1')},'pub','published'),({u('92')},{u('a1')},{u('c1')},'draft','draft');
    insert into public.assignment_classes (assignment_id, class_id) values ({u('91')},{u('e1')});
    insert into public.lessons (id, owner_id, course_id, lesson_key, title) values ({u('71')},{u('a1')},{u('c1')},'les1','L1');
    delete from realtime.messages; select set_config('hevanti.rt_sent', '', true);
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # who may listen
    t('L1 teacher listens to own class', T1, 'authenticated', LISTEN(f'c:{K1}'), 'val=true')
    t('L2 student listens to own class', S1, 'authenticated', LISTEN(f'c:{K1}'), 'val=true')
    t('L3 student of another class: no', S2, 'authenticated', LISTEN(f'c:{K1}'), 'val=false')
    t('L4 other teacher: no', T2, 'authenticated', LISTEN(f'c:{K1}'), 'val=false')
    t('L5 own user channel', S1, 'authenticated', LISTEN(f'u:{S1}'), 'val=true')
    t('L6 someone else\'s user channel: no', S2, 'authenticated', LISTEN(f'u:{S1}'), 'val=false')
    t('L7 private student, personal class', S3, 'authenticated', LISTEN(f'c:{KP}'), 'val=true')
    t('L8 garbage topic: false, no error', S1, 'authenticated', LISTEN('c:not-a-uuid'), 'val=false')
    t('L9 no user: false', None, 'postgres', [S('', LISTEN(f'u:{S1}'))], 'val=false')
    t('L10 anon cannot call the check', None, 'postgres', [('anon', None, LISTEN(f'u:{S1}'))], 'err=42501:')
    # the RLS policy as Realtime uses it (topic in realtime.topic())
    POL = lambda topic: f"select set_config('realtime.topic', '{topic}', true); select count(*)::text from realtime.messages where topic = '{topic}'"
    t('R1 member sees the class ping', None, 'postgres', [PG(f"select realtime.send('{{\"k\":\"x\"}}', 'ping', 'c:{K1}', true)"), S(S1, POL(f'c:{K1}'))], 'val=1')
    t('R2 non-member sees nothing', None, 'postgres', [PG(f"select realtime.send('{{\"k\":\"x\"}}', 'ping', 'c:{K1}', true)"), S(S2, POL(f'c:{K1}'))], 'val=0')
    t('R3 user ping only to its user', None, 'postgres', [PG(f"select realtime.send('{{\"k\":\"x\"}}', 'ping', 'u:{S1}', true)"), S(S2, POL(f'u:{S1}'))], 'val=0')
    t('R4 client cannot send (no insert policy)', S1, 'authenticated', f"insert into realtime.messages (topic, extension, payload, event, private) values ('c:{K1}', 'broadcast', '{{}}', 'ping', true)", 'err=42501:')
    t('R5 anon sees nothing', None, 'postgres', [PG(f"select realtime.send('{{\"k\":\"x\"}}', 'ping', 'u:{S1}', true)"), ('anon', None, f"select count(*)::text from realtime.messages")], 'val=0')
    # triggers: what is sent
    t('T1 board post -> class', None, 'postgres', [CLEAR, PG(f"insert into public.class_posts (class_id, author_id, body) values ('{K1}', '{T1}', 'x')"), PG(SENT)], f'val=c:{K1}>board')
    t('T2 direct chat -> student + teacher, thread id only', None, 'postgres', [CLEAR, PG(f"insert into public.chat_messages (thread_id, author_id, body) values ('{P}f1', '{T1}', 'hi')"), PG(SENT)], f'val=u:{T1}>chat/f1,u:{S1}>chat/f1')
    t('T3 class chat -> class + teacher', None, 'postgres', [CLEAR, PG(f"insert into public.chat_messages (thread_id, author_id, body) values ('{P}f2', '{S1}', 'hi')"), PG(SENT)], f'val=c:{K1}>chat/f2,u:{T1}>chat/f2')
    t('T4 payload has no message text', None, 'postgres', [CLEAR, PG(f"insert into public.chat_messages (thread_id, author_id, body) values ('{P}f1', '{T1}', 'secret')"), PG("select count(*)::text from realtime.messages where payload::text like '%secret%'")], 'val=0')
    t('T5 three files in one statement -> one ping', None, 'postgres', [CLEAR, PG(f"insert into public.class_files (class_id, path, title, mime_type, size_bytes, created_by) select '{K1}', 'p' || g, 't', 'application/pdf', 1, '{T1}' from generate_series(1,3) g"), PG(SENT)], f'val=c:{K1}>files')
    t('T6 link -> class', None, 'postgres', [CLEAR, PG(f"insert into public.class_links (class_id, title, url, position, created_by) values ('{K1}', 't', 'https://a.example', 0, '{T1}')"), PG(SENT)], f'val=c:{K1}>links')
    t('T7 topic status -> class', None, 'postgres', [CLEAR, PG(f"insert into public.topics (id, course_id, title, position) values ({u('61')}, '{P}c1', 't', 0)"), CLEAR,
        PG(f"insert into public.topic_study_status (class_id, topic_id, course_id, status) values ('{K1}', {u('61')}, '{P}c1', 'learning')"), PG(SENT)], f'val=c:{K1}>topics')
    t('T8 new topic -> every class of the course', None, 'postgres', [CLEAR, PG(f"insert into public.topics (course_id, title, position) values ('{P}c1', 't', 0)"), PG(SENT)], f'val=c:{K1}>topics,c:{KP}>topics')
    t('T9 lesson touched without visible change: nothing', None, 'postgres', [CLEAR, PG(f"update public.lessons set updated_at = now() where id = {u('71')}"), PG(SENT)], 'val=-')
    t('T10 lesson renamed -> every class of the course', None, 'postgres', [CLEAR, PG(f"update public.lessons set title = 'L2' where id = {u('71')}"), PG(SENT)], f'val=c:{K1}>lessons,c:{KP}>lessons')
    t('T11 draft edit: nothing', None, 'postgres', [CLEAR, PG(f"update public.assignments set title = 'x' where id = {u('92')}"), PG(SENT)], 'val=-')
    t('T12 published assignment change -> class + owner', None, 'postgres', [CLEAR, PG(f"update public.assignments set title = 'y' where id = {u('91')}"), PG(SENT)], f'val=c:{K1}>asg/91,u:{T1}>progress/91')
    t('T13 recipient added -> student', None, 'postgres', [CLEAR, PG(f"insert into public.course_enrollments (course_id, student_id) values ('{P}c1', '{S1}') on conflict do nothing"), CLEAR,
        PG(f"insert into public.assignment_students (assignment_id, student_id) values ({u('91')}, '{S1}') on conflict do nothing"), PG(f"select count(*)::text from realtime.messages where topic = 'u:{S1}' and payload->>'k' = 'asg'")], 'val=1')
    t('T14 notification -> recipient only', None, 'postgres', [PG(f"insert into public.class_posts (id, class_id, author_id, body) values ({u('81')}, '{K1}', '{T1}', 'x')"), CLEAR,
        PG(f"insert into public.board_notifications (recipient_id, class_id, post_id) values ('{S1}', '{K1}', {u('81')})"), PG(SENT)], f'val=u:{S1}>notify')
    t('T15 student joins -> class roster + student', None, 'postgres', [CLEAR, PG(f"insert into public.class_students (class_id, course_id, student_id) values ('{K1}', '{P}c1', '{S3}')"), PG(SENT)], f'val=c:{K1}>roster,u:{S3}>classes')
    t('T16 layout -> class', None, 'postgres', [CLEAR, PG(f"update public.classes set title = 'k1b' where id = '{K1}'"), PG(SENT)], f'val=c:{K1}>layout')
    t('T17 broken realtime.send never breaks the write', None, 'postgres', [PG("create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $$ begin raise exception 'boom'; end $$"),
        PG(f"insert into public.class_posts (class_id, author_id, body) values ('{K1}', '{T1}', 'still saved')"), PG("select count(*)::text from public.class_posts where body = 'still saved'")], 'val=1')
    t('T18 student cannot call rt_ping', S1, 'authenticated', f"select private.rt_ping('c:{K1}', 'x')", 'err=42501:')
    t('D1 ledger row written', None, 'postgres', [PG("select count(*)::text from private.applied_migrations where version = '20261230000100'")], 'val=1')
    r.run(T)
    r.run([('RB1 rollback removes every M20 object', None, 'postgres', [PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select ((select count(*) from pg_trigger where tgname like 'rt\\_%') + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname like 'rt\\_%') + (select count(*) from pg_policies where policyname = 'hevanti_rt_listen') + (select count(*) from private.applied_migrations where version = '20261230000100'))::text")], 'val=0')])
    r.finish()

if __name__ == '__main__':
    main()
