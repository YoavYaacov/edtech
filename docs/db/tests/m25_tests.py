"""Local tests for M25 (put a reopened submission back to submitted: teacher action + automatic at the deadline).
Runs against the LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m25_tests.py
The replica has no pg_cron, so this file swaps the extension line for a small stub (cron.job + cron.schedule/unschedule)."""
import os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'replica'))
sys.path.insert(0, HERE)
from sqltest import Runner
import m22_tests as m22

D = os.path.join(HERE, '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261230000500_resubmit_for_student.sql')
ROLLBACK = os.path.join(HERE, '..', 'rollback', '20261230000500_resubmit_for_student_rollback.sql')
CRON_STUB = """
create schema if not exists cron;
create table if not exists cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
create or replace function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
create or replace function cron.unschedule(p_id bigint) returns boolean language sql as $$ delete from cron.job where jobid = p_id returning true $$;
"""
u, S, PG = m22.u, m22.S, m22.PG
T1, T2, S1, S2 = m22.T1, m22.T2, m22.S1, m22.S2
A_SUB = m22.A_SUB
REOPEN = m22.REOPEN
def TSUB(a=A_SUB, s=S1): return f"select public.teacher_submit_for_student('{a}', '{s}')"
def ROW(a=A_SUB, s=S1): return (f"select (submitted_at is not null)::text || '/' || coalesce(submitted_by, '-') || '/' || (reopened_at is not null)::text "
                                f"from public.assignment_students where assignment_id = '{a}' and student_id = '{s}'")
ATTEMPTS = f"select string_agg((select count(*) from public.answer_submissions sb where sb.answer_id = an.id)::text, ',' order by an.assignment_question_id) from public.answers an where an.student_id = '{S1}' and an.assignment_question_id in ({u('e1')},{u('e2')})"
AUTO = PG("select private.auto_submit_reopened()")
OLD_REOPEN = PG(f"update public.assignment_students set reopened_at = now() - interval '2 hours' where assignment_id = '{A_SUB}' and student_id = '{S1}'")

def build(r):
    m22.build(r)
    # M23/M24 (chat push) do not touch these tables; only their ledger row is needed for the gate
    r.fixtures("insert into private.applied_migrations (version, name) values ('20261230000400', 'push_vapid (test stub)')")
    sql = open(MIG, encoding='utf-8').read()
    sql = sql.replace('create extension if not exists pg_cron with schema pg_catalog;', CRON_STUB)
    sql = re.sub(r'(?im)^\s*(begin|commit);\s*$', '', sql)
    r.fixtures(sql)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # reopen now records itself
    t('R1 reopen sets reopened_at, clears submitted_by', None, 'postgres', [S(T1, REOPEN()), PG(ROW())], 'val=false/-/true')
    t('R2 reopen still works as in M22', T1, 'authenticated', REOPEN(), 'json={"ok": true, "answers_reopened": 2}')
    # the teacher's action
    t('T1 teacher submits the unchanged answers: no new attempt', None, 'postgres', [S(T1, REOPEN()), S(T1, TSUB()), PG("select (" + ROW() + ") || '|' || (" + ATTEMPTS + ")")],
      'val=true/teacher/true|1,1')
    t('T2 result says how many answers', None, 'postgres', [S(T1, REOPEN()), S(T1, TSUB())], 'json={"ok": true, "answers_submitted": 2}')
    t('T3 an answer the student changed gets attempt 2', None, 'postgres', [S(T1, REOPEN()),
        S(S1, f"update public.answers set content = 'one v2' where id = {u('d1')}"), S(T1, TSUB()), PG(ATTEMPTS)], 'val=2,1')
    t('T4 the new attempt holds the latest text', None, 'postgres', [S(T1, REOPEN()),
        S(S1, f"update public.answers set content = 'one v2' where id = {u('d1')}"), S(T1, TSUB()),
        PG(f"select content from public.answer_submissions where answer_id = {u('d1')} order by attempt_number desc limit 1")], 'val=one v2')
    t('T5 answers locked again', None, 'postgres', [S(T1, REOPEN()), S(T1, TSUB()), PG(m22.STATUSES)], 'val=submitted,submitted')
    t('T6 student cannot edit after it', None, 'postgres', [S(T1, REOPEN()), S(T1, TSUB()),
        S(S1, f"update public.answers set content = 'x' where id = {u('d1')} returning id")], 'rows=0')
    t('T7 an emptied answer stays a draft', None, 'postgres', [S(T1, REOPEN()),
        S(S1, f"update public.answers set content = '  ' where id = {u('d2')}"), S(T1, TSUB()), PG(m22.STATUSES)], 'val=submitted,draft')
    t('T8 works after the assignment was closed', None, 'postgres', [S(T1, REOPEN()),
        PG(f"update public.assignments set status = 'closed', closed_at = now() where id = '{A_SUB}'"), S(T1, TSUB())], 'json={"ok": true}')
    t('T9 not reopened (never submitted)', T1, 'authenticated', TSUB(s=S2), 'json={"ok": false, "reason": "not_reopened"}')
    t('T10 already submitted', T1, 'authenticated', TSUB(), 'json={"ok": false, "reason": "already_submitted"}')
    t('T11 second call after it', None, 'postgres', [S(T1, REOPEN()), S(T1, TSUB()), S(T1, TSUB())], 'json={"ok": false, "reason": "already_submitted"}')
    t('T12 another teacher: not allowed', None, 'postgres', [S(T1, REOPEN()), S(T2, TSUB())], 'err=42501:Not allowed')
    t('T13 the student: not allowed', None, 'postgres', [S(T1, REOPEN()), S(S1, TSUB())], 'err=42501:Not allowed')
    t('T14 anon cannot call', None, 'postgres', [('anon', None, TSUB())], 'err=42501:')
    t('T15 the helper is not callable by clients', T1, 'authenticated', f"select private.submit_for_student('{A_SUB}', '{S1}', 'teacher')", 'err=42501:')
    t('T16 student resubmits himself: submitted_by stays empty', None, 'postgres', [S(T1, REOPEN()),
        S(S1, f"select public.submit_answer({u('e1')})"), S(S1, f"select public.submit_answer({u('e2')})"),
        S(S1, f"select public.submit_assignment('{A_SUB}', true)"), PG(ROW())], 'val=true/-/true')
    # automatic at the deadline
    t('A1 due date passed after the reopen: submitted automatically', None, 'postgres', [S(T1, REOPEN()), OLD_REOPEN,
        PG(f"update public.assignments set due_at = now() - interval '1 minute' where id = '{A_SUB}'"), AUTO, PG(ROW())], 'val=true/auto/true')
    t('A2 counts what it did', None, 'postgres', [S(T1, REOPEN()), OLD_REOPEN,
        PG(f"update public.assignments set due_at = now() - interval '1 minute' where id = '{A_SUB}'"), AUTO], 'val=1')
    t('A3 reopened after the due date: left alone', None, 'postgres', [S(T1, REOPEN()),
        PG(f"update public.assignments set due_at = now() - interval '1 day' where id = '{A_SUB}'"), AUTO, PG(ROW())], 'val=false/-/true')
    t('A4 due date still ahead: nothing', None, 'postgres', [S(T1, REOPEN()), OLD_REOPEN,
        PG(f"update public.assignments set due_at = now() + interval '1 day' where id = '{A_SUB}'"), AUTO], 'val=0')
    t('A5 closed after the reopen: submitted automatically', None, 'postgres', [S(T1, REOPEN()), OLD_REOPEN,
        PG(f"update public.assignments set status = 'closed', closed_at = now() where id = '{A_SUB}'"), AUTO, PG(ROW())], 'val=true/auto/true')
    t('A6 a student who started and never submitted: submitted automatically at the due date', None, 'postgres', [
        PG(f"insert into public.answers (assignment_question_id, student_id, content) values ({u('e1')}, {u('b2')}, 'draft')"),
        PG(f"update public.assignments set due_at = now() - interval '1 minute' where id = '{A_SUB}'"), AUTO, PG(ROW(s=S2))], 'val=true/auto/false')
    t('A6b ... and the answer is submitted as attempt 1', None, 'postgres', [
        PG(f"insert into public.answers (assignment_question_id, student_id, content) values ({u('e1')}, {u('b2')}, 'draft')"),
        PG(f"update public.assignments set due_at = now() - interval '1 minute' where id = '{A_SUB}'"), AUTO,
        PG(f"select an.status || '/' || (select max(attempt_number) from public.answer_submissions where answer_id = an.id) from public.answers an where an.student_id = '{S2}'")], 'val=submitted/1')
    t('A6c a student with no answer stays not submitted', None, 'postgres', [
        PG(f"update public.assignments set due_at = now() - interval '1 minute' where id = '{A_SUB}'"), AUTO, PG(ROW(s=S2))], 'val=false/-/false')
    t('A6d only blank answers count as not started', None, 'postgres', [
        PG(f"insert into public.answers (assignment_question_id, student_id, content) values ({u('e1')}, {u('b2')}, '   ')"),
        PG(f"update public.assignments set due_at = now() - interval '1 minute' where id = '{A_SUB}'"), AUTO, PG(ROW(s=S2))], 'val=false/-/false')
    t('A6e a started student when the assignment is closed', None, 'postgres', [
        PG(f"insert into public.answers (assignment_question_id, student_id, content) values ({u('e1')}, {u('b2')}, 'draft')"),
        PG(f"update public.assignments set status = 'closed', closed_at = now() where id = '{A_SUB}'"), AUTO, PG(ROW(s=S2))], 'val=true/auto/false')
    t('A6f a started student, due date ahead: nothing', None, 'postgres', [
        PG(f"insert into public.answers (assignment_question_id, student_id, content) values ({u('e1')}, {u('b2')}, 'draft')"),
        PG(f"update public.assignments set due_at = now() + interval '1 day' where id = '{A_SUB}'"), AUTO], 'val=0')
    t('A7 running twice does nothing more', None, 'postgres', [S(T1, REOPEN()), OLD_REOPEN,
        PG(f"update public.assignments set due_at = now() - interval '1 minute' where id = '{A_SUB}'"), AUTO, AUTO], 'val=0')
    t('A8 the job is scheduled every 10 minutes', None, 'postgres', [PG("select schedule || ' ' || command from cron.job where jobname = 'hevanti_auto_submit_reopened'")],
      'val=*/10 * * * * select private.auto_submit_reopened()')
    t('A9 the auto function is not callable by clients', T1, 'authenticated', "select private.auto_submit_reopened()", 'err=42501:')
    t('B1 backfill: none in these fixtures (every row with answers is submitted)', None, 'postgres', [PG("select count(*) from public.assignment_students where reopened_at is not null")], 'val=0')
    t('E1 ledger row written once', None, 'postgres', [PG("select count(*) from private.applied_migrations where version = '20261230000500'")], 'val=1')
    t('E2 bad submitted_by value refused', None, 'postgres', [PG(f"update public.assignment_students set submitted_by = 'x' where student_id = '{S2}'")], 'err=23514:')
    r.run(T)
    r.run([('RB1 rollback: columns, functions and job gone; reopen back to M22', None, 'postgres', [
        PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')
           .replace("if exists (select 1 from pg_extension where extname = 'pg_cron') then", "if true then")),
        PG("select (select count(*) from information_schema.columns where table_name = 'assignment_students' and column_name in ('reopened_at','submitted_by'))"
           " || '/' || (select count(*) from pg_proc where proname in ('teacher_submit_for_student','submit_for_student','auto_submit_reopened'))"
           " || '/' || (select count(*) from cron.job) || '/' || (select count(*) from private.applied_migrations where version = '20261230000500')"
           " || '/' || (select (prosrc not like '%reopened_at%')::text from pg_proc where proname = 'reopen_submission')")], 'val=0/0/0/0/true')])
    r.finish()

if __name__ == '__main__':
    main()
