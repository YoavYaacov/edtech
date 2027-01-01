"""Local tests for M22 (teacher returns a whole-assignment submission for correction before checking starts).
Runs against the LOCAL replica only.
Build first (the replica builder has no realtime schema, so stop before M21; this file adds M21 itself with its stub):
  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m22_tests.py"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'replica'))
sys.path.insert(0, HERE)
from sqltest import Runner
from m20_tests import STUB

D = os.path.join(HERE, '..', '..', '..', 'supabase', 'migrations')
M21 = os.path.join(D, '20261230000100_realtime_pings.sql')
MIG = os.path.join(D, '20261230000200_reopen_submission.sql')
ROLLBACK = os.path.join(HERE, '..', 'rollback', '20261230000200_reopen_submission_rollback.sql')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
T1, T2, S1, S2 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2'))
A_SUB, A_CLOSED, A_LEGACY, A_PAST = (f'{P}{x}' for x in ('91', '92', '93', '94'))
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
def REOPEN(a=A_SUB, s=S1): return f"select public.reopen_submission('{a}', '{s}')"
def AT(a=A_SUB, s=S1): return f"select coalesce(submitted_at::text, 'null') from public.assignment_students where assignment_id = '{a}' and student_id = '{s}'"
STATUSES = f"select string_agg(status, ',' order by assignment_question_id) from public.answers where student_id = '{S1}' and assignment_question_id in ({u('e1')},{u('e2')})"
SUBMITTED_AT = "'2026-12-30 10:00:00+00'"

def build(r):
    r.fixtures(STUB)
    r.apply(M21, MIG)
    cols = "kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level"
    def asg(x, title, kind): return f"({u(x)},{u('a1')},{u('c1')},'{title}','{kind}','final_answer',true,true,true,'after_submission','after_submission','progress')"
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b2')},'active');
    insert into public.questions (id, owner_id, course_id, title, status, question_type) values ({u('f1')},{u('a1')},{u('c1')},'Q','ready','text'),({u('f2')},{u('a1')},{u('c1')},'Q2','ready','text');
    insert into public.assignments (id, owner_id, course_id, title, {cols}) values
      {asg('91','sub','submission')}, {asg('92','closed','submission')}, {asg('94','past','submission')};
    insert into public.assignments (id, owner_id, course_id, title) values ({u('93')},{u('a1')},{u('c1')},'legacy');
    insert into public.assignment_questions (id, assignment_id, question_id, position)
      values ({u('e1')},{u('91')},{u('f1')},1),({u('e2')},{u('91')},{u('f2')},2),({u('e3')},{u('92')},{u('f1')},1),
             ({u('e4')},{u('93')},{u('f1')},1),({u('e5')},{u('94')},{u('f1')},1);
    update public.assignments set status = 'published', published_at = now();
    update public.assignments set closed_at = now() where id = {u('92')};
    update public.assignments set due_at = now() - interval '1 day', allow_late_submission = false where id = {u('94')};
    insert into public.assignment_students (assignment_id, student_id, submitted_at)
      select id, {u('b1')}, {SUBMITTED_AT} from public.assignments;
    insert into public.assignment_students (assignment_id, student_id) values ({u('91')},{u('b2')});
    insert into public.answers (id, assignment_question_id, student_id, content, status, submitted_at)
      values ({u('d1')},{u('e1')},{u('b1')},'one','submitted',now()),({u('d2')},{u('e2')},{u('b1')},'two','submitted',now());
    insert into public.answer_submissions (id, answer_id, attempt_number, content) values ({u('51')},{u('d1')},1,'one'),({u('52')},{u('d2')},1,'two');
    insert into public.assignment_progress (assignment_question_id, student_id, state) values ({u('e1')},{u('b1')},'solved'),({u('e2')},{u('b1')},'solved');
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # the happy path
    t('A1 owner teacher reopens', T1, 'authenticated', REOPEN(), 'json={"ok": true, "answers_reopened": 2}')
    t('A2 submission time cleared', None, 'postgres', [S(T1, REOPEN()), PG(AT())], 'val=null')
    t('A3 submitted answers back to draft', None, 'postgres', [S(T1, REOPEN()), PG(STATUSES)], 'val=draft,draft')
    t('A4 earlier attempts kept', None, 'postgres', [S(T1, REOPEN()), PG(f"select count(*) from public.answer_submissions where answer_id in ({u('d1')},{u('d2')})")], 'val=2')
    t('A5 student can edit the answer again', None, 'postgres', [S(T1, REOPEN()),
        S(S1, f"update public.answers set content = 'one more' where id = {u('d1')} returning id")], 'rows=1')
    t('A6 before reopen the student cannot edit', S1, 'authenticated', f"update public.answers set content = 'x' where id = {u('d1')} returning id", 'rows=0')
    t('A7 student submits the answer again: attempt 2', None, 'postgres', [S(T1, REOPEN()), S(S1, f"select public.submit_answer({u('e1')})")], 'json={"ok": true, "attempt": 2}')
    t('A8 student submits the whole assignment again', None, 'postgres', [S(T1, REOPEN()),
        S(S1, f"select public.submit_answer({u('e1')})"), S(S1, f"select public.submit_answer({u('e2')})"),
        S(S1, f"select public.submit_assignment('{A_SUB}', true)")], 'json={"ok": true}')
    t('A9 second reopen of an open submission says not_submitted', None, 'postgres', [S(T1, REOPEN()), S(T1, REOPEN())], 'json={"ok": false, "reason": "not_submitted"}')
    t('A10 student pinged and teacher grid pinged', None, 'postgres', [PG("delete from realtime.messages; select set_config('hevanti.rt_sent', '', true)"), S(T1, REOPEN()),
        PG("select string_agg(topic || '>' || (payload->>'k'), ',' order by topic) from realtime.messages")], f'val=u:{T1}>progress,u:{S1}>asg')
    # who may call it
    t('B1 another teacher: not allowed', T2, 'authenticated', REOPEN(), 'err=42501:Not allowed')
    t('B2 the student: not allowed', S1, 'authenticated', REOPEN(), 'err=42501:Not allowed')
    t('B3 anon cannot call', None, 'postgres', [('anon', None, REOPEN())], 'err=42501:')
    t('B4 a student who is not a recipient: not allowed', T1, 'authenticated', REOPEN(s=T2), 'err=42501:Not allowed')
    t('B5 nothing changed after a refused call', None, 'postgres', [S(T2, f"select 1"), PG(AT())], 'val=2026-12-30 10:00:00+00')
    # when it refuses
    t('C1 not submitted', T1, 'authenticated', REOPEN(s=S2), 'json={"ok": false, "reason": "not_submitted"}')
    t('C2 closed assignment', T1, 'authenticated', REOPEN(a=A_CLOSED), 'json={"ok": false, "reason": "closed"}')
    t('C3 legacy assignment', T1, 'authenticated', REOPEN(a=A_LEGACY), 'json={"ok": false, "reason": "not_a_submission"}')
    t('C4 past due, no late work', T1, 'authenticated', REOPEN(a=A_PAST), 'json={"ok": false, "reason": "past_due"}')
    t('C5 a draft feedback exists: checking started', None, 'postgres', [PG(f"insert into public.feedback (submission_id, teacher_id) values ({u('52')}, {u('a1')})"),
        S(T1, REOPEN())], 'json={"ok": false, "reason": "review_started"}')
    t('C6 and nothing changed', None, 'postgres', [PG(f"insert into public.feedback (submission_id, teacher_id) values ({u('52')}, {u('a1')})"),
        S(T1, REOPEN()), PG("select (" + AT() + ") || '/' || (" + STATUSES + ")")], 'val=2026-12-30 10:00:00+00/submitted,submitted')
    # the lock on submitted_at still holds everywhere else
    t('D1 direct change still refused, even as owner role', None, 'postgres', [PG(f"update public.assignment_students set submitted_at = null where assignment_id = '{A_SUB}' and student_id = '{S1}'")], 'err=42501:submitted_at is immutable')
    t('D2 a flag for another row does not open this one', None, 'postgres', [PG(f"select set_config('hevanti.reopen_submission', '{A_SUB}:{S2}', true)"),
        PG(f"update public.assignment_students set submitted_at = null where assignment_id = '{A_SUB}' and student_id = '{S1}'")], 'err=42501:submitted_at is immutable')
    t('D3 the flag never allows a new time, only NULL', None, 'postgres', [PG(f"select set_config('hevanti.reopen_submission', '{A_SUB}:{S1}', true)"),
        PG(f"update public.assignment_students set submitted_at = now() where assignment_id = '{A_SUB}' and student_id = '{S1}'")], 'err=42501:submitted_at is immutable')
    t('D4 the flag is cleared after the call', None, 'postgres', [S(T1, REOPEN()), PG("select coalesce(current_setting('hevanti.reopen_submission', true), '')")], 'val=')
    t('D5 student cannot update the row directly', S1, 'authenticated', f"update public.assignment_students set submitted_at = null where student_id = '{S1}'", 'err=42501:')
    t('D6 first submission (NULL to a time) still works', None, 'postgres', [PG(f"update public.assignment_students set submitted_at = now() where assignment_id = '{A_SUB}' and student_id = '{S2}' returning 1")], 'rows=1')
    t('E1 ledger row written once', None, 'postgres', [PG("select count(*) from private.applied_migrations where version = '20261230000200'")], 'val=1')
    r.run(T)
    r.run([('RB1 rollback: function gone, trigger function back to the M6a body', None, 'postgres', [
        PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select (select count(*) from pg_proc where proname = 'reopen_submission') || '/' || (select count(*) from private.applied_migrations where version = '20261230000200')"
           " || '/' || (select prosrc not like '%reopen%' from pg_proc where proname = 'assignment_students_submitted_once')")], 'val=0/0/true')])
    r.finish()

if __name__ == '__main__':
    main()
