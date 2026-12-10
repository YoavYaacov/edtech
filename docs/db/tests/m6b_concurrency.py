"""Concurrency tests (local replica only): parallel hint reveals, parallel assignment submissions. Run: python3 -I docs/db/tests/m6b_concurrency.py
Creates a throw-away database 'dryc' from the replica (committed fixtures, so several connections can see them) and drops it at the end.
Pass --no-lock to run with the advisory lock REMOVED from reveal_hint (the test must then fail: proves it detects the race)."""
import os, re, sys, threading
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
import psycopg2
import m6b_tests as m
from sqltest import Runner

HOST, PORT = os.environ.get('PGDIR', '/tmp/pgdry'), int(os.environ.get('PGPORT', 5499))
def conn(db): return psycopg2.connect(host=HOST, port=PORT, user='postgres', dbname=db)
admin = conn('postgres'); admin.autocommit = True; ac = admin.cursor()
ac.execute("select pg_terminate_backend(pid) from pg_stat_activity where datname in ('dry','dryc') and pid <> pg_backend_pid()")
ac.execute('drop database if exists dryc'); ac.execute('create database dryc template dry')
try:
    r = Runner('dryc')
    if '--no-lock' in sys.argv:
        src = open(os.path.join(m.ROOT, 'M6b_migration.sql'), encoding='utf-8').read()
        nolock = src.replace("perform pg_advisory_xact_lock(hashtextextended(p_assignment_question_id::text || v_uid::text, 0));", "")
        assert nolock != src; open('/tmp/M6b_nolock.sql', 'w', encoding='utf-8').write(nolock); m.ROOT, orig = '/tmp', m.ROOT
        os.replace('/tmp/M6b_nolock.sql', '/tmp/M6b_migration.sql')
        for f in ('M5b_migration.sql', 'M6a_migration.sql'): open('/tmp/' + f, 'w').write(open(os.path.join(orig, f), encoding='utf-8').read())
    m.build(r); r.c.commit()

    def worker(uid, sql, barrier, out, i):
        c = conn('dryc'); c.autocommit = True; cur = c.cursor()
        cur.execute('set role authenticated'); cur.execute("select set_config('request.jwt.claim.sub', %s, false)", (uid,))
        barrier.wait()
        try: cur.execute(sql); out[i] = ('ok', str(cur.fetchone()[0]))
        except psycopg2.Error as e: out[i] = ('err', e.pgcode, e.diag.message_primary)
        c.close()

    def race(sqls, reset_sql):
        bad = []
        for n in range(30):
            a = conn('dryc'); a.autocommit = True; a.cursor().execute(reset_sql); a.close()
            out = [None] * len(sqls); bar = threading.Barrier(len(sqls))
            ts = [threading.Thread(target=worker, args=(m.B1, s, bar, out, i)) for i, s in enumerate(sqls)]
            [t.start() for t in ts]; [t.join() for t in ts]
            yield n, out

    failures = []
    # (1) two parallel hint reveals by the same student on a staged assignment: levels 1 and 2, no errors
    for n, out in race([m.hint(2)] * 2, "delete from public.question_reveals"):
        lv = sorted(re.findall(r"'level': (\d)", ' '.join(o[1] for o in out if o[0] == 'ok')))
        if any(o[0] == 'err' for o in out) or lv != ['1', '2']: failures.append(('hints', n, out))
    # (2) two parallel submissions of the same assignment: exactly one ok, one already_submitted, no errors
    for n, out in race([m.submit_a(1)] * 2, "delete from public.assignment_students where assignment_id = '%s'; insert into public.assignment_students (assignment_id, student_id) values ('%s', '%s')" % (m.P + m.G[1], m.P + m.G[1], m.B1)):
        txt = [o[1] for o in out if o[0] == 'ok']
        if any(o[0] == 'err' for o in out) or sum("'ok': True" in t for t in txt) != 1 or sum('already_submitted' in t for t in txt) != 1: failures.append(('submit', n, out))
    r.c.rollback()
    if failures:
        print(f'FAIL {len(failures)} of 60 races, first: {failures[0]}'); rc = 1
    else: print('60 races passed (30 hint, 30 submit)'); rc = 0
finally:
    ac.execute("select pg_terminate_backend(pid) from pg_stat_activity where datname='dryc' and pid <> pg_backend_pid()"); ac.execute('drop database if exists dryc')
sys.exit(rc)
