"""Local tests for M24 (VAPID keys in Vault). LOCAL replica only (Vault is a stub there).
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m24_tests.py   (applies M23 and M24 itself)"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner
D = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations')
ROLLBACK = os.path.join(os.path.dirname(__file__), '..', 'rollback', '20261230000400_push_vapid_rollback.sql')
PG = lambda sql: ('postgres', None, sql)
SR = lambda sql: ('service_role', None, sql)
K1 = """'{"publicKey":{"kty":"EC","x":"a"},"privateKey":{"kty":"EC","d":"secret1"},"applicationServerKey":"%s"}'::jsonb""" % ('A' * 87)
K2 = """'{"publicKey":{"kty":"EC","x":"b"},"privateKey":{"kty":"EC","d":"secret2"},"applicationServerKey":"%s"}'::jsonb""" % ('B' * 87)

def main():
    r = Runner()
    r.apply(os.path.join(D, '20261230000300_push_subscriptions.sql'), os.path.join(D, '20261230000400_push_vapid.sql'))
    r.fixtures("grant usage on schema vault to service_role; grant select on vault.decrypted_secrets to service_role;")
    T = [
        ('V1 nothing stored yet: null', None, 'service_role', "select (public.push_vapid_keys() is null)::text", 'val=true'),
        ('V2 first candidate is stored and returned', None, 'service_role', f"select public.push_vapid_keys({K1})->'privateKey'->>'d'", 'val=secret1'),
        ('V3 a later candidate does not replace it', None, 'postgres', [SR(f"select public.push_vapid_keys({K1})"), SR(f"select public.push_vapid_keys({K2})->'privateKey'->>'d'")], 'val=secret1'),
        ('V4 stored in Vault under its own name, once', None, 'postgres', [SR(f"select public.push_vapid_keys({K1})"), SR(f"select public.push_vapid_keys({K2})"), PG("select count(*)::text from vault.secrets where name = 'hevanti_push_vapid'")], 'val=1'),
        ('V5 read without candidate after storing', None, 'postgres', [SR(f"select public.push_vapid_keys({K1})"), SR("select public.push_vapid_keys()->>'applicationServerKey'")], 'val=' + 'A' * 87),
        ('V6 malformed candidate refused', None, 'service_role', """select public.push_vapid_keys('{"publicKey":1}'::jsonb)""", 'err=22023:'),
        ('V7 students cannot call it', 'x', 'authenticated', "select public.push_vapid_keys()", 'err=42501:'),
        ('V8 anon cannot call it', None, 'anon', "select public.push_vapid_keys()", 'err=42501:'),
        ('V9 other Vault secrets untouched', None, 'postgres', [PG("select vault.create_secret('k', 'other_secret')"), SR(f"select public.push_vapid_keys({K1})"), PG("select secret from vault.secrets where name = 'other_secret'")], 'val=k'),
        ('D1 ledger', None, 'postgres', "select count(*)::text from private.applied_migrations where version = '20261230000400'", 'val=1'),
    ]
    r.run(T)
    r.run([('RB1 rollback removes the function and ledger row', None, 'postgres', [PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select ((select count(*) from pg_proc where proname = 'push_vapid_keys') + (select count(*) from private.applied_migrations where version = '20261230000400'))::text")], 'val=0')])
    r.finish()

if __name__ == '__main__':
    main()
