"""Local tests for M29 (delete a live lesson). Runs against the LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m29_tests.py
Builds on m28_tests (fixtures: LL = live lesson on K1 with items I1, I2; LD = draft lesson on K1)."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'replica'))
sys.path.insert(0, HERE)
from sqltest import Runner
import m28_tests as m28

D = os.path.join(HERE, '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261231000200_live_delete.sql')
ROLLBACK = os.path.join(HERE, '..', 'rollback', '20261231000200_live_delete_rollback.sql')
u, S, PG = m28.u, m28.S, m28.PG
T1, T2, S1, S2 = m28.T1, m28.T2, m28.S1, m28.S2
K1 = m28.K1
LL, LD, I1 = m28.LL, m28.LD, m28.I1
SENT, PINGS, CLEAR = m28.SENT, m28.PINGS, m28.CLEAR
COUNT = lambda les: f"select ((select count(*) from public.live_lessons where id = {les}) || '/' || (select count(*) from public.live_lesson_items where lesson_id = {les}))"
DEL = lambda les: f"select public.live_delete({les})"

def main():
    r = Runner(); m28.build(r); r.apply(MIG); T = []
    t = lambda *a: T.append(a)
    t('P1 student cannot delete', S1, 'authenticated', DEL(LL), 'err=P0002:')
    t('P2 other teacher cannot delete', T2, 'authenticated', DEL(LL), 'err=P0002:')
    t('P3 anon cannot call', None, 'anon', DEL(LL), 'err=42501:')
    t('P4 unknown lesson', T1, 'authenticated', DEL(u('ff')), 'err=P0002:')
    t('P5 nothing deleted by refused calls', None, 'postgres', [PG(COUNT(LL))], 'val=1/2')
    t('D1 open lesson: students get a last message, class gets a ping', None, 'postgres',
      [CLEAR, S(T1, DEL(LL)), PG(f"select ({SENT}) || ' | ' || ({PINGS})")], f'val=l:{K1}>meta#1 | c:{K1}>live')
    t('D2 lesson and its examples are gone', None, 'postgres', [S(T1, DEL(LL)), PG(COUNT(LL))], 'val=0/0')
    t('D3 draft: deleted, no lesson message', None, 'postgres',
      [CLEAR, S(T1, DEL(LD)), PG(f"select ({SENT}) || ' | ' || ({COUNT(LD)})")], 'val=- | 0/0')
    t('D4 ended lesson can be deleted too', None, 'postgres',
      [PG(f"insert into public.live_lessons (id, class_id, owner_id, status) values ({u('d9')}, '{K1}', {u('a1')}, 'ended')"),
       CLEAR, S(T1, DEL(u('d9'))), PG(f"select ({SENT}) || ' | ' || ({COUNT(u('d9'))})")], 'val=- | 0/0')
    t('D5 old draft-only delete still works', None, 'postgres',
      [PG(f"insert into public.live_lessons (id, class_id, owner_id, status) values ({u('da')}, '{K1}', {u('a1')}, 'draft')"),
       S(T1, f"select public.live_delete_draft({u('da')})"), PG(COUNT(u('da')))], 'val=0/0')
    r.run(T)
    r.fixtures("savepoint rb")
    r.apply(ROLLBACK)
    r.cur.execute("select to_regprocedure('public.live_delete(uuid)') is null and to_regprocedure('public.live_delete_draft(uuid)') is not null and not exists (select 1 from private.applied_migrations where version = '20261231000200')")
    if r.cur.fetchone()[0]: r.passed += 1
    else: r.failed.append(('RB rollback removes only live_delete', True, False))
    r.fixtures("rollback to savepoint rb")
    r.finish()

if __name__ == '__main__':
    main()
