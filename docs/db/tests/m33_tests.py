"""Local tests for M33 (live lesson: every board or example keeps its own question). LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m33_tests.py
Builds on m32_tests (M21 + M28 + M29 + M30 + M32; lesson LL live on K1: I1 (active), I2, board B1; questions Q1 of T1, Q2 of T2)."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'replica'))
sys.path.insert(0, HERE)
from sqltest import Runner
import m32_tests as m32
import m30_tests as m30

D = os.path.join(HERE, '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20270101000400_live_item_side.sql')
ROLLBACK = os.path.join(HERE, '..', 'rollback', '20270101000400_live_item_side_rollback.sql')
u, S, PG = m32.u, m32.S, m32.PG
T1, T2, S1 = m32.T1, m32.T2, m32.S1
LL, LD, I1, I2, B1 = m32.LL, m32.LD, m32.I1, m32.I2, m30.B1
Q1, Q2 = m30.Q1, m30.Q2
CLEAR = m32.CLEAR
SIDE = lambda q='null': f"select public.live_set_side({LL}, {q})"
ACT = lambda item: f"select public.live_set_active({LL}, {item})"
def LES(col, les=LL): return f"select ({col})::text from public.live_lessons where id = {les}"
def IQ(item): return f"select coalesce(data->>'q', 'none') from public.live_lesson_items where id = {item}"

def build(r, with_mig=True):
    m32.build(r)
    # a lesson that already shows a question before M33 (M30 behaviour): the backfill keeps it on its active example
    r.fixtures(f"update public.live_lessons set side = jsonb_build_object('q', {Q1}), public_side = jsonb_build_object('q', {Q1}) where id = {LL};")
    if with_mig:
        r.apply(MIG)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    q1 = Q1[1:-7]
    t('F1 backfill: the shown question is recorded on the active example', None, 'postgres', IQ(I1), f'val={q1}')
    t('F2 other examples hold none', None, 'postgres', IQ(I2), 'val=none')
    t('A1 switching to an example without a question: no panel', None, 'postgres', [S(T1, ACT(I2)), PG(LES("coalesce(side::text, 'none') || '/' || coalesce(public_side::text, 'none')"))], 'val=none/none')
    t('A2 switching back brings its question', None, 'postgres', [S(T1, ACT(I2)), S(T1, ACT(I1)), PG(LES("side->>'title'"))], 'val=Parabola')
    t('A3 public copy follows while live', None, 'postgres', [S(T1, ACT(I2)), S(T1, ACT(I1)), PG(LES("public_side->>'title'"))], 'val=Parabola')
    t('S1 choosing a question records it on the active example', None, 'postgres', [S(T1, ACT(B1)), S(T1, SIDE(Q1)), PG(IQ(B1))], f'val={q1}')
    t('S2 each example keeps its own', None, 'postgres', [S(T1, ACT(B1)), S(T1, SIDE(Q1)), S(T1, ACT(I2)), PG(LES("coalesce(side->>'title', 'none')"))], 'val=none')
    t('S3 removing the question (null) clears the example', None, 'postgres', [S(T1, SIDE()), PG(IQ(I1))], 'val=none')
    t('S4 not the teacher\'s question: not found', T1, 'authenticated', SIDE(Q2), 'json={"ok": false, "reason": "not_found"}')
    t('S5 never a solution or hint in the copy', None, 'postgres', [S(T1, ACT(B1)), S(T1, SIDE(Q1)), S(T1, ACT(I2)), S(T1, ACT(B1)),
        PG(LES("(public_side::text like '%SOLUTION%' or public_side::text like '%HINT%' or public_side::text like '%FINAL%')::text"))], 'val=false')
    t('S6 part images listed in paths', None, 'postgres', [S(T1, ACT(B1)), S(T1, SIDE(Q1)), PG(LES("jsonb_array_length(side->'paths')"))], 'val=2')
    t('P1 while paused the public copy stays', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, ACT(I2)),
        PG(LES("coalesce(side::text, 'none') || '/' || (public_side->>'q')"))], f'val=none/{q1}')
    t('P2 resume publishes it', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, ACT(I2)), S(T1, f"select public.live_set_status({LL}, 'live')"),
        PG(LES("coalesce(public_side::text, 'none')"))], 'val=none')
    t('M1 one meta message per switch while live', None, 'postgres', [CLEAR, S(T1, ACT(I2)), PG("select string_agg(payload->>'t', ',') from realtime.messages where event = 'live'")], 'val=meta')
    t('C1 student cannot switch', S1, 'authenticated', ACT(I2), 'err=P0002:')
    t('C2 student cannot choose', S1, 'authenticated', SIDE(Q1), 'err=P0002:')
    t('C3 helper not callable', T1, 'authenticated', f"select private.live_side_of({Q1})", 'err=42501:')
    t('C4 item of another lesson refused', T1, 'authenticated', f"select public.live_set_active({LL}, {u('d7')})", 'json={"ok": false, "reason": "invalid_input"}')
    t('C5 garbage q in data: no panel, no error', None, 'postgres', [PG(f"update public.live_lesson_items set data = '{{\"q\":\"nope\"}}' where id = {I2}"), S(T1, ACT(I2))], 'json={"ok": true}')
    t('O1 student reads the state with the panel', None, 'postgres', [S(T1, ACT(I2)), S(T1, ACT(I1)), S(S1, f"select public.live_state({LL})->'lesson'->'side'->>'title'")], 'val=Parabola')
    t('O2 ledger', None, 'postgres', "select name from private.applied_migrations where version = '20270101000400'", 'val=live_item_side')
    r.run(T)
    if os.path.exists(ROLLBACK):
        r.cur.execute('savepoint rb')
        r.apply(ROLLBACK)
        RB = [
            ('B1 helper gone', None, 'postgres', "select count(*)::text from pg_proc where proname = 'live_side_of'", 'val=0'),
            ('B2 q keys gone', None, 'postgres', "select count(*)::text from public.live_lesson_items where data ? 'q'", 'val=0'),
            ('B3 M28 set_active back: side stays when switching', None, 'postgres', [S(T1, ACT(I2)), PG(LES("side->>'q'"))], f'val={q1}'),
            ('B4 M30 set_side still works', T1, 'authenticated', SIDE(Q1), 'json={"ok": true}'),
            ('B5 ledger gone', None, 'postgres', "select count(*)::text from private.applied_migrations where version = '20270101000400'", 'val=0'),
        ]
        r.run(RB)
    r.finish()

if __name__ == '__main__':
    main()
