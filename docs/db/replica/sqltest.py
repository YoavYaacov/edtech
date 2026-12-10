"""Local test harness for migrations (R1+). NEVER point it at the live database: it connects to the local replica only.
Usage from a test file:  from sqltest import Runner; r = Runner(); r.apply(path...); r.fixtures(sql); r.run(tests); r.finish()
Everything runs in ONE transaction that is rolled back at the end; each test runs inside a savepoint.
Expectations (exact): 'rows=N' | 'val=TEXT' | 'json={...}' (every listed key must equal) | 'err=SQLSTATE:prefix of message or constraint'
"""
import json, os, re, sys
import psycopg2

class Runner:
    def __init__(self, dbname='dry'):
        self.c = psycopg2.connect(host=os.environ.get('PGDIR', '/tmp/pgdry'), port=int(os.environ.get('PGPORT', 5499)), user='postgres', dbname=dbname)
        self.c.autocommit = False
        self.cur = self.c.cursor(); self.passed = 0; self.failed = []

    def apply(self, *paths):
        for p in paths:
            sql = open(p, encoding='utf-8').read()
            sql = re.sub(r'(?im)^\s*(begin|commit);\s*$', '', sql)   # one outer transaction, rolled back at the end
            self.cur.execute(sql)

    def fixtures(self, sql):
        self.cur.execute(sql)

    def _check(self, expect, status):
        for alt in expect.split(' || '):
            if alt.startswith('err='):
                if status[0] == 'err':
                    code, _, want = alt[4:].partition(':'); got_code, msg, cname = status[1:]
                    if got_code == code and (want == '' or msg.startswith(want) or cname == want): return True
            elif status[0] == 'ok':
                kind, val = status[1], status[2]
                if alt.startswith('rows=') and kind == 'rows' and str(val) == alt[5:]: return True
                if alt.startswith('val=') and kind == 'val' and str(val) == alt[4:]: return True
                if alt.startswith('json=') and kind == 'val':
                    want = json.loads(alt[5:]); got = val if isinstance(val, dict) else json.loads(val)
                    if all(got.get(k) == v for k, v in want.items()): return True
        return False

    def run(self, tests):
        # test = (id, uid_or_None, role, sql_with_%s_params_free, expect)
        for tid, uid, role, sql, expect in tests:
            self.cur.execute('savepoint t')
            status = None
            try:
                steps = sql if isinstance(sql, list) else [(role, uid, sql)]   # several steps: (role, uid, sql); the LAST one is checked
                for r, u, q in steps:
                    self.cur.execute('reset role')
                    if r != 'postgres':
                        self.cur.execute(f'set local role {r}')
                        self.cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (u or '',))
                    self.cur.execute(q)
                if self.cur.description:
                    rows = self.cur.fetchall()
                    status = ('ok', 'val', rows[0][0]) if len(rows) == 1 and len(rows[0]) == 1 and expect.startswith(('val=', 'json=')) else ('ok', 'rows', len(rows))
                else:
                    status = ('ok', 'rows', self.cur.rowcount)
            except psycopg2.Error as e:
                status = ('err', e.pgcode or '', (e.diag.message_primary or ''), e.diag.constraint_name or '')
            self.cur.execute('rollback to savepoint t'); self.cur.execute('reset role')
            if self._check(expect, status): self.passed += 1
            else: self.failed.append((tid, expect, status))

    def finish(self):
        self.c.rollback()
        for tid, exp, got in self.failed: print(f'FAIL {tid}\n   expected {exp}\n   got      {got}')
        print(f'{self.passed} passed, {len(self.failed)} failed'); sys.exit(1 if self.failed else 0)
