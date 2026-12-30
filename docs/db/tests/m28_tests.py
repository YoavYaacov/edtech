"""Local tests for M28 (live lessons: tables, functions, realtime policies). Runs against the LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m28_tests.py
Builds on m20_tests (realtime stub + M21 + fixtures: K1 = class of T1 with S1, K2 = class of T2 with S2,
KP = personal class of S3 under T1)."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'replica'))
sys.path.insert(0, HERE)
from sqltest import Runner
import m20_tests as m20

D = os.path.join(HERE, '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261231000100_live_lessons.sql')
ROLLBACK = os.path.join(HERE, '..', 'rollback', '20261231000100_live_lessons_rollback.sql')
u, S, PG = m20.u, m20.S, m20.PG
T1, T2, S1, S2, S3 = m20.T1, m20.T2, m20.S1, m20.S2, m20.S3
K1, K2, KP = m20.K1, m20.K2, m20.KP
LL, LD, I1, I2 = u('d1'), u('d2'), u('d5'), u('d6')       # live lesson on K1 (items I1, I2), draft lesson on K1
SENT = "select coalesce(string_agg(topic || '>' || (payload->>'t') || coalesce('#' || (payload->>'s'), ''), ',' order by inserted_at, payload->>'s'), '-') from realtime.messages where event = 'live'"
PINGS = "select coalesce(string_agg(topic || '>' || (payload->>'k'), ',' order by topic), '-') from realtime.messages where event = 'ping'"
CLEAR = PG("delete from realtime.messages; select set_config('hevanti.rt_sent', '', true)")
def ITEM(col, item=I1): return f"select ({col})::text from public.live_lesson_items where id = {item}"
def LES(col, les=LL): return f"select ({col})::text from public.live_lessons where id = {les}"
def STATE(les=LL): return f"select public.live_state({les})"
def PUSH(code, item=I1, at='null', hl='null'): return f"select public.live_push({item}, $${code}$$, {at}, {hl})"

def build(r):
    m20.build(r)
    r.apply(MIG)
    r.fixtures(f"""
    insert into public.live_lessons (id, class_id, owner_id, title, status, started_at, active_item_id, public_active_item_id)
      values ({LL}, {u('e1')}, {u('a1')}, 'loops', 'live', now(), {I1}, {I1}),
             ({LD}, {u('e1')}, {u('a1')}, 'prep', 'draft', null, null, null);
    insert into public.live_lesson_items (id, lesson_id, position, title, code, base_code, rev, is_public, public_code, public_rev)
      values ({I1}, {LL}, 0, 'one', 'A', 'START', 1, true, 'A', 1), ({I2}, {LL}, 1, 'two', 'B', 'B', 1, true, 'B', 1),
             ({u('d7')}, {LD}, 0, 'secret', 'DRAFTCODE', 'DRAFTCODE', 0, false, '', 0);
    delete from realtime.messages; select set_config('hevanti.rt_sent', '', true);
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # who may listen / track presence on l:<class>
    TOPIC = lambda c: f"select private.live_topic_ok('l:{c}')::text"
    t('L1 teacher of the class', T1, 'authenticated', TOPIC(K1), 'val=true')
    t('L2 student of the class', S1, 'authenticated', TOPIC(K1), 'val=true')
    t('L3 student of another class: no', S2, 'authenticated', TOPIC(K1), 'val=false')
    t('L4 other teacher: no', T2, 'authenticated', TOPIC(K1), 'val=false')
    t('L5 private student, own personal class', S3, 'authenticated', TOPIC(KP), 'val=true')
    t('L6 garbage topic', S1, 'authenticated', "select private.live_topic_ok('l:x')::text", 'val=false')
    t('L7 c: topic is not this policy', T1, 'authenticated', f"select private.live_topic_ok('c:{K1}')::text", 'val=false')
    PRES = lambda ext, c=K1: f"select set_config('realtime.topic', 'l:{c}', true); insert into realtime.messages (topic, extension, payload) values ('l:{c}', '{ext}', '{{}}')"
    t('L8 student may not track presence either', S1, 'authenticated', PRES('presence'), 'err=42501:')
    t('L9 student may NOT send broadcast', S1, 'authenticated', PRES('broadcast'), 'err=42501:')
    t('L10 teacher may NOT send broadcast from a browser either', T1, 'authenticated', PRES('broadcast'), 'err=42501:')
    t('L11 outsider may not track presence', S2, 'authenticated', PRES('presence'), 'err=42501:')
    # tables are closed
    t('C1 student cannot read the table', S1, 'authenticated', 'select * from public.live_lesson_items', 'err=42501:')
    t('C2 teacher cannot write the table directly', T1, 'authenticated', f"update public.live_lessons set title = 'x' where id = {LL}", 'err=42501:')
    t('C3 anon cannot call live_state', None, 'anon', STATE(), 'err=42501:')
    # reading
    t('R1 teacher reads the state', T1, 'authenticated', STATE(), 'json={"ok": true, "can_manage": true}')
    t('R2 student reads the state', S1, 'authenticated', STATE(), 'json={"ok": true, "can_manage": false}')
    t('R3 outsider: not found', S2, 'authenticated', STATE(), 'json={"ok": false, "reason": "not_found"}')
    t('R4 other teacher: not found', T2, 'authenticated', STATE(), 'json={"ok": false}')
    t('R5 student never sees a draft lesson', S1, 'authenticated', STATE(LD), 'json={"ok": false, "reason": "not_found"}')
    t('R6 student never gets base code', S1, 'authenticated', f"select (public.live_state({LL})->'items'->0 ? 'base_code')::text", 'val=false')
    t('R7 teacher gets base code', T1, 'authenticated', f"select public.live_state({LL})->'items'->0->>'base_code'", 'val=START')
    t('R8 student list has no drafts', S1, 'authenticated', f"select jsonb_array_length(public.live_list('{K1}'))::text", 'val=1')
    t('R9 teacher list has both', T1, 'authenticated', f"select jsonb_array_length(public.live_list('{K1}'))::text", 'val=2')
    t('R10 outsider list empty', S2, 'authenticated', f"select public.live_list('{K1}')::text", 'val=[]')
    t('R11 open lesson listed first', T1, 'authenticated', f"select public.live_list('{K1}')->0->>'status'", 'val=live')
    # pushing code
    t('P1 push saves and bumps rev', None, 'postgres', [S(T1, PUSH('A2')), PG(ITEM("code || '/' || rev || '/' || public_code"))], 'val=A2/2/A2')
    t('P2 push while live sends one code message with seq', None, 'postgres', [CLEAR, S(T1, PUSH('A2')), PG(SENT)], f'val=l:{K1}>code#1')
    t('P3 message carries the whole code and rev', None, 'postgres', [CLEAR, S(T1, PUSH('int x = 1;')),
        PG("select (payload->>'c') || '|' || (payload->>'r') || '|' || (payload->>'i') from realtime.messages where event = 'live'")], f"val=int x = 1;|2|{I1[1:-7]}")
    t('P4 student cannot push', S1, 'authenticated', PUSH('hack'), 'err=P0002:')
    t('P5 other teacher cannot push', T2, 'authenticated', PUSH('hack'), 'err=P0002:')
    t('P6 seq goes up by one per message', None, 'postgres', [CLEAR, S(T1, PUSH('a')), S(T1, PUSH('b')), S(T1, PUSH('c')), PG(SENT)],
      f'val=l:{K1}>code#1,l:{K1}>code#2,l:{K1}>code#3')
    t('P7 same code, other line: rev unchanged', None, 'postgres', [S(T1, PUSH('A', at='3')), PG(ITEM("rev || '/' || public_at_line"))], 'val=1/3')
    t('P8 highlight saved and public', None, 'postgres', [S(T1, PUSH('A', hl="'{2,3}'")), PG(ITEM('public_highlight'))], 'val={2,3}')
    t('P9 bad highlight refused', T1, 'authenticated', PUSH('A', hl="'{0}'"), 'json={"ok": false, "reason": "invalid_input"}')
    t('P10 too long refused', T1, 'authenticated', f"select public.live_push({I1}, repeat('x', 60001))", 'json={"ok": false, "reason": "too_long"}')
    PATCHED = lambda code, f, t2, ins, b='1': f"select public.live_push({I1}, $${code}$$, null, null, '{{\"b\": {b}, \"f\": {f}, \"t\": {t2}, \"i\": \"{ins}\"}}'::jsonb)"
    MSG = "select coalesce(payload->>'c', 'none') || '|' || coalesce(payload->>'d', 'none') || '|' || coalesce(payload->>'b', 'none') from realtime.messages where event = 'live'"
    LONG = 'A' + 'x' * 100
    t('Q1 a valid edit is sent as the edit only', None, 'postgres', [PG(f"update public.live_lesson_items set code = '{LONG}' where id = {I1}"), CLEAR,
        S(T1, PATCHED(LONG + 'Z', 101, 101, 'Z')), PG(MSG)], 'val=none|[101, 101, "Z"]|1')
    t('Q2 the saved code is the whole code', None, 'postgres', [PG(f"update public.live_lesson_items set code = '{LONG}' where id = {I1}"),
        S(T1, PATCHED(LONG + 'Z', 101, 101, 'Z')), PG(ITEM("length(code) || '/' || length(public_code)"))], 'val=102/102')
    t('Q3 an edit against an old version sends the whole code', None, 'postgres', [PG(f"update public.live_lesson_items set code = '{LONG}' where id = {I1}"), CLEAR,
        S(T1, PATCHED(LONG + 'Z', 101, 101, 'Z', b='0')), PG(f"select (payload ? 'c')::text from realtime.messages where event = 'live'")], 'val=true')
    t('Q4 an edit that does not give the code sends the whole code', None, 'postgres', [PG(f"update public.live_lesson_items set code = '{LONG}' where id = {I1}"), CLEAR,
        S(T1, PATCHED(LONG + 'Z', 0, 0, 'Q')), PG(f"select (payload ? 'c')::text from realtime.messages where event = 'live'")], 'val=true')
    t('Q5 a short code is always sent whole', None, 'postgres', [CLEAR, S(T1, PATCHED('AB', 1, 1, 'B')), PG(MSG)], 'val=AB|none|none')
    t('Q6 cursor move only: empty edit, no code', None, 'postgres', [CLEAR, S(T1, PUSH('A', at='2')), PG(MSG)], 'val=none|[0, 0, ""]|1')
    t('Q7 teacher state has the class size', T1, 'authenticated', f"select (public.live_state({LL})->'lesson'->>'members')", 'val=1')
    t('Q8 student state has no class size', S1, 'authenticated', f"select coalesce(public.live_state({LL})->'lesson'->>'members', 'null')", 'val=null')
    # pause / resume
    t('S1 pause sends meta and pings the class', None, 'postgres', [CLEAR, S(T1, f"select public.live_set_status({LL}, 'paused')"), PG(f"select ({SENT}) || ' ' || ({PINGS})")],
      f'val=l:{K1}>meta#1 c:{K1}>live')
    t('S2 push while paused: saved, not public, not sent', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), CLEAR, S(T1, PUSH('PRIVATE')),
        PG(ITEM("code || '/' || public_code") + " union all " + SENT)], 'rows=2')
    t('S2b paused push: public copy unchanged', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, PUSH('PRIVATE')), PG(ITEM("code || '/' || public_code"))], 'val=PRIVATE/A')
    t('S2c paused push: nothing sent', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), CLEAR, S(T1, PUSH('PRIVATE')), PG(SENT)], 'val=-')
    t('S3 student state while paused shows the old code', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, PUSH('PRIVATE')),
        S(S1, f"select public.live_state({LL})->'items'->0->>'code'")], 'val=A')
    t('S4 example added while paused is hidden from students', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"),
        S(T1, f"select public.live_add_item({LL}, 'new', 'java', 'N')"), S(S1, f"select jsonb_array_length(public.live_state({LL})->'items')::text")], 'val=2')
    t('S5 resume publishes everything', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, PUSH('PRIVATE')),
        S(T1, f"select public.live_add_item({LL}, 'new', 'java', 'N')"), S(T1, f"select public.live_set_status({LL}, 'live')"),
        S(S1, f"select jsonb_array_length(public.live_state({LL})->'items') || '/' || (public.live_state({LL})->'items'->0->>'code')")], 'val=3/PRIVATE')
    t('S6 cannot pause a draft', T1, 'authenticated', f"select public.live_set_status({LD}, 'paused')", 'json={"ok": false, "reason": "not_live"}')
    t('S7 second open lesson in the class refused', T1, 'authenticated', f"select public.live_set_status({LD}, 'live')", 'json={"ok": false, "reason": "already_live"}')
    t('S8 end publishes and stamps ended_at', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'ended')"), PG(LES("status || '/' || (ended_at is not null)"))], 'val=ended/true')
    t('S9 ended lesson cannot be pushed', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'ended')"), S(T1, PUSH('x'))], 'json={"ok": false, "reason": "ended"}')
    t('S10 ended lesson cannot be reopened', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'ended')"), S(T1, f"select public.live_set_status({LL}, 'live')")],
      'json={"ok": false, "reason": "ended"}')
    t('S11 after end the draft may go live', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'ended')"), S(T1, f"select public.live_set_status({LD}, 'live')")],
      'json={"ok": true, "status": "live"}')
    t('S12 student cannot change status', S1, 'authenticated', f"select public.live_set_status({LL}, 'ended')", 'err=P0002:')
    t('S13 draft push sends nothing', None, 'postgres', [CLEAR, S(T1, PUSH('x', item=u('d7'))), PG(SENT)], 'val=-')
    # create
    CREATE = lambda st='live', cls=K2, frm='null': f"select public.live_create('{cls}', 'T', 'java', 'class Main {{}}', '{st}', {frm})"
    t('N1 create live in another class', T2, 'authenticated', CREATE(), 'json={"ok": true}')
    t('N2 create live where one is open: refused', T1, 'authenticated', CREATE(cls=K1), 'json={"ok": false, "reason": "already_live"}')
    t('N3 draft allowed next to an open lesson', T1, 'authenticated', CREATE('draft', K1), 'json={"ok": true}')
    t('N4 not my class', T1, 'authenticated', CREATE(cls=K2), 'err=P0002:')
    t('N5 student cannot create', S1, 'authenticated', CREATE(cls=K1), 'err=P0002:')
    t('N6 created live: one public item, active set, class pinged', None, 'postgres', [CLEAR, S(T2, CREATE()),
        PG(f"select count(*)::text || '/' || bool_and(i.is_public)::text || '/' || bool_and(l.active_item_id = i.id)::text || ' ' || ({PINGS}) from public.live_lessons l join public.live_lesson_items i on i.lesson_id = l.id where l.class_id = '{K2}'")],
      f'val=1/true/true c:{K2}>live')
    t('N7 copy from an earlier lesson keeps its examples and starting points', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'ended')"),
        S(T1, CREATE(cls=K1, frm=LL)), PG(f"select string_agg(i.code || ':' || i.base_code, ',' order by i.position) from public.live_lesson_items i join public.live_lessons l on l.id = i.lesson_id where l.class_id = '{K1}' and l.status = 'live'")],
      'val=A:START,B:B')
    t('N8 other teacher cannot copy my lesson', T2, 'authenticated', CREATE(frm=LL), 'err=P0002:')
    t('N9 bad language', T1, 'authenticated', f"select public.live_create('{K1}', 'T', 'python', '', 'draft')", 'json={"ok": false, "reason": "invalid_input"}')
    t('N10 private student page works too', T1, 'authenticated', CREATE(cls=KP), 'json={"ok": true}')
    # items
    t('I1 add item: active + public while live', None, 'postgres', [S(T1, f"select public.live_add_item({LL}, 'three', 'csharp', 'C')"),
        PG(f"select i.title || '/' || i.language || '/' || i.is_public || '/' || (l.public_active_item_id = i.id) from public.live_lesson_items i join public.live_lessons l on l.id = i.lesson_id where i.title = 'three'")],
      'val=three/csharp/true/true')
    t('I2 duplicate lands right after', None, 'postgres', [S(T1, f"select public.live_duplicate_item({I1}, 'one copy')"),
        PG(f"select string_agg(title, ',' order by position) from public.live_lesson_items where lesson_id = {LL}")], 'val=one,one copy,two')
    t('I3 reorder', None, 'postgres', [S(T1, f"select public.live_reorder_items({LL}, array[{I2}, {I1}])"),
        PG(f"select string_agg(title, ',' order by position) from public.live_lesson_items where lesson_id = {LL}")], 'val=two,one')
    t('I4 reorder with a missing id refused', T1, 'authenticated', f"select public.live_reorder_items({LL}, array[{I2}])", 'json={"ok": false, "reason": "invalid_input"}')
    t('I5 reorder with a foreign id refused', T1, 'authenticated', f"select public.live_reorder_items({LL}, array[{I2}, {u('d7')}])", 'json={"ok": false}')
    t('I6 delete active moves to the neighbour', None, 'postgres', [S(T1, f"select public.live_delete_item({I1})"), PG(LES(f"(active_item_id = {I2}) || '/' || (public_active_item_id = {I2})"))], 'val=true/true')
    t('I7 last item cannot be deleted', None, 'postgres', [S(T1, f"select public.live_delete_item({I1})"), S(T1, f"select public.live_delete_item({I2})")],
      'json={"ok": false, "reason": "last_item"}')
    t('I8 rename + language', None, 'postgres', [S(T1, f"select public.live_update_item({I1}, 'renamed', 'csharp')"), PG(ITEM("title || '/' || language"))], 'val=renamed/csharp')
    t('I9 set active switches students too', None, 'postgres', [CLEAR, S(T1, f"select public.live_set_active({LL}, {I2})"),
        PG(f"select ({LES(f'(public_active_item_id = {I2})::text')}) || ' ' || ({SENT})")], f'val=true l:{K1}>meta#1')
    t('I10 set active to a foreign item refused', T1, 'authenticated', f"select public.live_set_active({LL}, {u('d7')})", 'json={"ok": false}')
    t('I11 student cannot add', S1, 'authenticated', f"select public.live_add_item({LL}, 'x', 'java', '')", 'err=P0002:')
    t('I12 base code is teacher only and not sent', None, 'postgres', [CLEAR, S(T1, f"select public.live_set_base({I1}, 'NEWBASE')"), PG(f"select ({ITEM('base_code')}) || ' ' || ({SENT})")], 'val=NEWBASE -')
    t('I13 student cannot set base', S1, 'authenticated', f"select public.live_set_base({I1}, 'x')", 'err=P0002:')
    # runs
    RUN = lambda item=I1: f"""select public.live_push_run({item}, '{{"id": "r1", "st": "done", "status": "OK", "out": "hi\\n", "rev": 1}}'::jsonb)"""
    t('U1 run saved and public', None, 'postgres', [S(T1, RUN()), PG(ITEM("public_run->>'out'"))], 'val=hi\n')
    t('U2 run sent as one message', None, 'postgres', [CLEAR, S(T1, RUN()), PG(SENT)], f'val=l:{K1}>run#1')
    t('U3 student cannot push a run', S1, 'authenticated', RUN(), 'err=P0002:')
    t('U4 huge run refused', T1, 'authenticated', f"select public.live_push_run({I1}, jsonb_build_object('out', repeat('x', 40001)))", 'json={"ok": false, "reason": "too_long"}')
    # draft delete
    t('D1 draft can be deleted', T1, 'authenticated', f"select public.live_delete_draft({LD})", 'json={"ok": true}')
    t('D2 a taught lesson cannot', T1, 'authenticated', f"select public.live_delete_draft({LL})", 'json={"ok": false, "reason": "not_draft"}')
    # class removal cleans up
    t('X1 deleting the class removes its lessons', None, 'postgres', [PG(f"delete from public.class_students where class_id = '{K1}'; delete from public.classes where id = '{K1}'"),
        PG(f"select count(*)::text from public.live_lesson_items where lesson_id in ({LL}, {LD})")], 'val=0')
    r.run(T)
    # rollback leaves nothing behind
    r.fixtures("savepoint rb")
    r.apply(ROLLBACK)
    r.cur.execute("select count(*) from pg_proc where proname like 'live\\_%' or proname = 'live_topic_ok'")
    n = r.cur.fetchone()[0]
    r.cur.execute("select count(*) from pg_policies where policyname like 'hevanti_live%'")
    p = r.cur.fetchone()[0]
    r.cur.execute("select to_regclass('public.live_lessons') is null and not exists (select 1 from private.applied_migrations where version = '20261231000100')")
    ok = r.cur.fetchone()[0]
    if n == 0 and p == 0 and ok: r.passed += 1
    else: r.failed.append(('RB rollback removes everything', 'all gone', (n, p, ok)))
    r.fixtures("rollback to savepoint rb")
    r.finish()

if __name__ == '__main__':
    main()
