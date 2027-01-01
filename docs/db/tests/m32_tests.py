"""Local tests for M32 (live lesson: a student writes the code from their own screen). LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m32_tests.py
Builds on m30_tests (M21 + M28 + M29 + M30 + fixtures: lesson LL live on K1 with code items I1 (active), I2 and board B1;
draft LD on K1). Adds S3 to K1 as a second student."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'replica'))
sys.path.insert(0, HERE)
from sqltest import Runner
import m30_tests as m30

D = os.path.join(HERE, '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20270101000300_live_control.sql')
ROLLBACK = os.path.join(HERE, '..', 'rollback', '20270101000300_live_control_rollback.sql')
u, S, PG = m30.u, m30.S, m30.PG
T1, T2, S1, S2, S3 = m30.T1, m30.T2, m30.S1, m30.S2, m30.S3
K1, KP = m30.K1, m30.KP
LL, LD, I1, I2 = m30.LL, m30.LD, m30.I1, m30.I2
CLEAR = m30.CLEAR
MSGS = "select coalesce(string_agg(payload->>'t', ',' order by (payload->>'s')::int), '-') from realtime.messages where event = 'live'"
def LES(col): return f"select ({col})::text from public.live_lessons where id = {LL}"
def ITEM(col, item=I1): return f"select ({col})::text from public.live_lesson_items where id = {item}"
HAND = lambda up='true', who='null': f"select public.live_hand({LL}, {up}, {who})"
GIVE = lambda who: f"select public.live_control({LL}, {who})"
PUSH = lambda code, item=I1: f"select public.live_push({item}, $${code}$$)"
RUN = lambda item=I1: f"select public.live_push_run({item}, '{{\"st\":\"done\"}}'::jsonb)"
ST = lambda path: f"select (public.live_state({LL})#>'{{{path}}}')::text"

def build(r):
    m30.build(r)
    r.apply(MIG)
    r.fixtures(f"""
    insert into public.class_students (class_id, course_id, student_id) values ('{K1}', {u('c1')}, '{S3}');
    update public.profiles set full_name = 'Dana Levi' where id = '{S1}';
    update public.profiles set full_name = 'Noa Bar' where id = '{S3}';
    delete from realtime.messages; select set_config('hevanti.rt_sent', '', true);
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    s1, s3, t1 = f"'{S1}'", f"'{S3}'", f"'{T1}'"
    # hands
    t('H1 student raises a hand', None, 'postgres', [S(S1, HAND()), PG(f"select (hands->0->>'u') from public.live_lessons where id = {LL}")], f'val={S1}')
    t('H2 one hand message', None, 'postgres', [CLEAR, S(S1, HAND()), PG(MSGS)], 'val=hand')
    t('H3 raising twice sends nothing more', None, 'postgres', [S(S1, HAND()), CLEAR, S(S1, HAND()), PG(MSGS)], 'val=-')
    t('H4 outsider cannot', S2, 'authenticated', HAND(), 'err=P0002:')
    t('H5 other teacher cannot', T2, 'authenticated', HAND('false', s1), 'err=P0002:')
    t('H6 teacher sees the hand with the name', None, 'postgres', [S(S1, HAND()), S(T1, ST('lesson,control,hands,0,name'))], 'val="Dana Levi"')
    t('H7 student sees only their own hand flag', None, 'postgres', [S(S1, HAND()), S(S1, ST('lesson,control'))], 'json={"me": false, "other": false, "hand": true}')
    t('H8 student gets no hands list', None, 'postgres', [S(S1, HAND()), S(S3, f"select (public.live_state({LL})->'lesson'->'control' ? 'hands')::text")], 'val=false')
    t('H9 classmate does not see the other hand', None, 'postgres', [S(S1, HAND()), S(S3, ST('lesson,control,hand'))], 'val=false')
    t('H10 student lowers own hand', None, 'postgres', [S(S1, HAND()), S(S1, HAND('false')), PG(LES('jsonb_array_length(hands)'))], 'val=0')
    t('H11 teacher lowers a hand', None, 'postgres', [S(S1, HAND()), S(T1, HAND('false', s1)), PG(LES('jsonb_array_length(hands)'))], 'val=0')
    t('H12 teacher cannot raise', T1, 'authenticated', HAND('true', s1), 'json={"ok": false, "reason": "invalid_input"}')
    t('H13 not in a draft lesson', S1, 'authenticated', f"select public.live_hand({LD}, true)", 'err=P0002:')
    t('H14 two hands kept in order', None, 'postgres', [S(S3, HAND()), S(S1, HAND()), S(T1, ST('lesson,control,hands,1,name'))], 'val="Dana Levi"')
    # giving
    t('G1 teacher gives the writing', None, 'postgres', [S(T1, GIVE(s1)), PG(LES('control_user'))], f'val={S1}')
    t('G2 the hand goes down', None, 'postgres', [S(S1, HAND()), S(S3, HAND()), S(T1, GIVE(s1)), PG(f"select (hands->0->>'u') || '/' || jsonb_array_length(hands) from public.live_lessons where id = {LL}")], f'val={S3}/1')
    t('G3 one ctl message, no id in it', None, 'postgres', [CLEAR, S(T1, GIVE(s1)), PG("select (payload->>'t') || '/' || (payload ? 'u')::text from realtime.messages where event = 'live'")], 'val=ctl/false')
    t('G4 not a student of the class', T1, 'authenticated', GIVE(f"'{S2}'"), 'json={"ok": false, "reason": "not_student"}')
    t('G5 a student cannot give', S1, 'authenticated', GIVE(s1), 'err=P0002:')
    t('G6 taking back', None, 'postgres', [S(T1, GIVE(s1)), S(T1, GIVE('null')), PG(LES("coalesce(control_user::text, 'none')"))], 'val=none')
    t('G7 only while live', T1, 'authenticated', f"select public.live_control({LD}, {s1})", 'json={"ok": false, "reason": "not_live"}')
    t('G8 teacher state names who writes', None, 'postgres', [S(T1, GIVE(s1)), S(T1, ST('lesson,control,name'))], 'val="Dana Levi"')
    t('G9 roster of the class', T1, 'authenticated', f"select jsonb_array_length(public.live_state({LL})->'lesson'->'control'->'roster')::text", 'val=2')
    t('G10 holder sees me', None, 'postgres', [S(T1, GIVE(s1)), S(S1, ST('lesson,control'))], 'json={"me": true, "other": false}')
    t('G11 classmate sees other', None, 'postgres', [S(T1, GIVE(s1)), S(S3, ST('lesson,control'))], 'json={"me": false, "other": true}')
    # writing
    t('W1 holder writes the active example', None, 'postgres', [S(T1, GIVE(s1)), S(S1, PUSH('BY STUDENT')), PG(ITEM("code || '/' || public_code"))], 'val=BY STUDENT/BY STUDENT')
    t('W2 class gets the code message', None, 'postgres', [S(T1, GIVE(s1)), CLEAR, S(S1, PUSH('BY STUDENT')), PG(MSGS)], 'val=code')
    t('W3 holder answer ok with rev', None, 'postgres', [S(T1, GIVE(s1)), S(S1, PUSH('BY STUDENT'))], 'json={"ok": true, "rev": 2}')
    t('W4 holder cannot write another example', None, 'postgres', [S(T1, GIVE(s1)), S(S1, PUSH('X', I2))], 'json={"ok": false, "reason": "not_holder"}')
    t('W5 teacher cannot write the active example meanwhile', None, 'postgres', [S(T1, GIVE(s1)), S(T1, PUSH('T'))], 'json={"ok": false, "reason": "student_writes"}')
    t('W6 teacher still writes another example', None, 'postgres', [S(T1, GIVE(s1)), S(T1, PUSH('T', I2))], 'json={"ok": true}')
    t('W7 classmate cannot write', None, 'postgres', [S(T1, GIVE(s1)), S(S3, PUSH('X'))], 'err=P0002:')
    t('W8 holder sends the terminal', None, 'postgres', [S(T1, GIVE(s1)), S(S1, RUN()), PG(ITEM("public_run->>'st'"))], 'val=done')
    t('W9 holder run of another example refused', None, 'postgres', [S(T1, GIVE(s1)), S(S1, RUN(I2))], 'json={"ok": false, "reason": "not_holder"}')
    t('W10 teacher run of the active example refused meanwhile', None, 'postgres', [S(T1, GIVE(s1)), S(T1, RUN())], 'json={"ok": false, "reason": "student_writes"}')
    t('W11 control follows the active example', None, 'postgres', [S(T1, GIVE(s1)), S(T1, f"select public.live_set_active({LL}, {I2})"), S(S1, PUSH('ON TWO', I2))], 'json={"ok": true}')
    t('W12 the old one is the teacher\'s again', None, 'postgres', [S(T1, GIVE(s1)), S(T1, f"select public.live_set_active({LL}, {I2})"), S(T1, PUSH('BACK'))], 'json={"ok": true}')
    t('W13 without control a student still cannot push', S1, 'authenticated', PUSH('hack'), 'err=P0002:')
    t('W14 after taking back the student cannot', None, 'postgres', [S(T1, GIVE(s1)), S(T1, GIVE('null')), S(S1, PUSH('X'))], 'err=P0002:')
    t('W15 after taking back the teacher writes', None, 'postgres', [S(T1, GIVE(s1)), S(T1, GIVE('null')), S(T1, PUSH('T'))], 'json={"ok": true}')
    # giving back, pause, end
    t('R1 holder gives it back', None, 'postgres', [S(T1, GIVE(s1)), S(S1, f"select public.live_release({LL})"), PG(LES("coalesce(control_user::text, 'none')"))], 'val=none')
    t('R2 a non-holder release changes nothing', None, 'postgres', [S(T1, GIVE(s1)), S(S3, f"select public.live_release({LL})"), PG(LES('control_user'))], f'val={S1}')
    t('R3 pause clears control and hands', None, 'postgres', [S(S3, HAND()), S(T1, GIVE(s1)), S(T1, f"select public.live_set_status({LL}, 'paused')"),
        PG(LES("coalesce(control_user::text, 'none') || '/' || jsonb_array_length(hands)"))], 'val=none/0')
    t('R4 resume does not bring it back', None, 'postgres', [S(T1, GIVE(s1)), S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, f"select public.live_set_status({LL}, 'live')"),
        PG(LES("coalesce(control_user::text, 'none')"))], 'val=none')
    t('R5 hand while paused refused', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(S1, HAND())], 'json={"ok": false, "reason": "not_live"}')
    t('R6 end clears control', None, 'postgres', [S(T1, GIVE(s1)), S(T1, f"select public.live_set_status({LL}, 'ended')"), PG(LES("coalesce(control_user::text, 'none')"))], 'val=none')
    # personal class (private lesson 1:1)
    t('P1 private student is in the roster', None, 'postgres', [PG(f"insert into public.live_lessons (id, class_id, owner_id, status, started_at) values ({u('f1')}, '{KP}', '{T1}', 'live', now())"),
        S(T1, f"select (public.live_state({u('f1')})->'lesson'->'control'->'roster'->0->>'u')")], f'val={S3}')
    t('P2 teacher gives to the private student', None, 'postgres', [PG(f"insert into public.live_lessons (id, class_id, owner_id, status, started_at) values ({u('f1')}, '{KP}', '{T1}', 'live', now())"),
        S(T1, f"select public.live_control({u('f1')}, {s3})")], 'json={"ok": true}')
    # closed as before
    t('C1 anon cannot', None, 'anon', HAND(), 'err=42501:')
    t('C2 helpers not callable', S1, 'authenticated', f"select private.live_write_item({I1})", 'err=42501:')
    t('C3 table still closed', S1, 'authenticated', f"update public.live_lessons set control_user = '{S1}'", 'err=42501:')
    t('O1 teacher push without control as before', T1, 'authenticated', PUSH('X'), 'json={"ok": true, "rev": 2}')
    t('O2 other teacher still not found', T2, 'authenticated', PUSH('X'), 'err=P0002:')
    t('O3 patch still sends only the edit', None, 'postgres', [CLEAR, S(T1, f"select public.live_push({I1}, 'A' || repeat('x', 100) || 'B', null, null, jsonb_build_object('b', 1, 'f', 1, 't', 1, 'i', repeat('x', 100) || 'B'))"),
        S(T1, f"select public.live_push({I1}, 'A' || repeat('x', 100) || 'BC', null, null, jsonb_build_object('b', 2, 'f', 102, 't', 102, 'i', 'C'))"),
        PG("select string_agg((payload ? 'd')::text, ',' order by (payload->>'s')::int) from realtime.messages where event = 'live'")], 'val=false,true')
    t('O4 ledger row', None, 'postgres', "select name from private.applied_migrations where version = '20270101000300'", 'val=live_control')
    r.run(T)
    if os.path.exists(ROLLBACK):
        r.cur.execute('savepoint rb')
        r.apply(ROLLBACK)
        RB = [
            ('B1 columns gone', None, 'postgres', "select count(*)::text from information_schema.columns where table_name = 'live_lessons' and column_name in ('control_user', 'control_since', 'hands')", 'val=0'),
            ('B2 functions gone', None, 'postgres', "select count(*)::text from pg_proc where proname in ('live_hand', 'live_control', 'live_release', 'live_write_item', 'live_control_reset')", 'val=0'),
            ('B3 teacher push works', T1, 'authenticated', PUSH('X'), 'json={"ok": true}'),
            ('B4 student push not found again', S1, 'authenticated', PUSH('X'), 'err=P0002:'),
            ('B5 state without control', T1, 'authenticated', f"select (public.live_state({LL})->'lesson' ? 'control')::text", 'val=false'),
            ('B6 state keeps side', T1, 'authenticated', f"select (public.live_state({LL})->'lesson' ? 'side')::text", 'val=true'),
            ('B7 ledger row gone', None, 'postgres', "select count(*)::text from private.applied_migrations where version = '20270101000300'", 'val=0'),
        ]
        r.run(RB)
    r.finish()

if __name__ == '__main__':
    main()
