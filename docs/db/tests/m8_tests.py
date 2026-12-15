"""Local tests for M8 (multi-part questions). Runs against the LOCAL replica only (full build). Run: python3 -I docs/db/tests/m8_tests.py"""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2'))
F1, F2 = f'{P}f1', f'{P}f2'          # F1 gets parts, F2 stays a plain question
IMG = '11111111-1111-4111-8111-11111111111'
def path(owner, q, n): return f"{owner}/{q}/{IMG}{n}.png"
def obj(owner, q, n): return f"insert into storage.objects (bucket_id, name, metadata) values ('question-images', '{path(owner, q, n)}', '{{\"mimetype\": \"image/png\", \"size\": 1000}}')"
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
def J(**k): return 'json=' + json.dumps(k)

PARTS = json.dumps([
    {"label": "", "body_md": "סעיף א", "points": 10, "hints": [{"level": 1, "content_md": "h1"}, {"level": 2, "content_md": "h2"}],
     "solution": {"solution_code": "", "explanation_md": "הסבר א", "final_answer_md": "x=2"}},
    {"label": "ב1", "body_md": "סעיף ב", "hints": [], "solution": {"final_answer_md": ""}},
])
def save(q=F1, parts=PARTS): return f"select public.save_question_parts('{q}', '{parts}'::jsonb)"
PUB = lambda a: f"select public.publish_assignment({u(a)})"
UNPUB = lambda a: f"select public.unpublish_assignment({u(a)})"
CHILD = lambda pos: f"(select id from public.assignment_questions where assignment_id = {u('91')} and parent_id is not null and position = {pos})"
CHILD2 = lambda pos: f"(select id from public.assignment_questions where assignment_id = {u('92')} and parent_id is not null and position = {pos})"

def build(r):
    r.apply(os.path.join(ROOT, 'M8_question_parts.sql'))
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2');
    insert into public.questions (id, owner_id, course_id, title, body_md, status, question_type) values
      ({u('f1')},{u('a1')},{u('c1')},'Q1','גוף משותף','ready','text'), ({u('f2')},{u('a1')},{u('c1')},'Q2','שאלה רגילה','ready','text'),
      ({u('f3')},{u('a2')},{u('c2')},'Q3','x','ready','text');
    insert into public.question_hints (question_id, level, content_md) values ({u('f1')}, 1, 'רמז כללי'), ({u('f2')}, 1, 'רמז רגיל');
    insert into public.question_solutions (question_id, solution_code, explanation_md, final_answer_md) values ({u('f1')}, '', 'פתרון כללי', 'כללי'), ({u('f2')}, '', 'פתרון', '7');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b2')},'active');
    insert into public.assignments (id, owner_id, course_id, title, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level) values
      ({u('91')},{u('a1')},{u('c1')},'g1','submission','full_solution',true,true,true,'after_submission','after_submission','full'),
      ({u('92')},{u('a1')},{u('c1')},'g2','guided','full_solution',false,true,true,'after_question_done','after_part_done','full');
    insert into public.assignment_questions (id, assignment_id, question_id, position) values
      ({u('81')},{u('91')},{u('f1')},1), ({u('82')},{u('91')},{u('f2')},2), ({u('83')},{u('92')},{u('f1')},1);
    insert into public.assignment_students (assignment_id, student_id) values ({u('91')},{u('b1')}),({u('92')},{u('b1')});
    {obj(A1, F1, 1)}; {obj(A1, F1, 2)}; {obj(A1, F1, 3)}; {obj(A1, F1, 4)};
    """)

def ans_submitted(aq_sql, student=B1):
    return PG(f"insert into public.answers (assignment_question_id, student_id, content, status, submitted_at) values ({aq_sql}, '{student}', 'x', 'submitted', now())")

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    first_part = f"(select id from public.question_parts where question_id = '{F1}' and position = 0)"
    # ---------- save parts ----------
    t('S1 owner saves two parts', A1, 'authenticated', save(), J(ok=True))
    t('S2 rows, positions, labels', None, 'postgres', [S(A1, save()), PG(f"select string_agg(position || ':' || label || ':' || coalesce(points::text,'-'), ',' order by position) from public.question_parts")], 'val=0::10.00,1:ב1:-')
    t('S3 hints and solution stored per part', None, 'postgres', [S(A1, save()), PG("select (select count(*) from public.question_part_hints) || '/' || (select string_agg(final_answer_md, '|' order by final_answer_md) from public.question_part_solutions)")], 'val=2/|x=2')
    t('S4 other teacher refused', A2, 'authenticated', save(), 'err=P0002:Question not found')
    t('S5 student refused', B1, 'authenticated', save(), 'err=P0002:Question not found')
    t('S6 anon refused', None, 'postgres', [('anon', None, save())], 'err=42501:')
    t('S7 resave in swapped order keeps ids', None, 'postgres', [S(A1, save()),
        PG("create temp table _p as select id, position from public.question_parts; grant select on _p to authenticated"),
        S(A1, "select public.save_question_parts('" + F1 + "', jsonb_build_array(jsonb_build_object('id', (select id from _p where position = 1), 'body_md', 'B'), jsonb_build_object('id', (select id from _p where position = 0), 'body_md', 'A')))"),
        PG("select string_agg(q.body_md || (q.id = p.id)::text, ',' order by q.position) from public.question_parts q join _p p on p.id = q.id")], 'val=Btrue,Atrue')
    t('S8 dropping a part removes it with its hints and solution', None, 'postgres', [S(A1, save()),
        S(A1, f"select public.save_question_parts('{F1}', jsonb_build_array(jsonb_build_object('id', {first_part}, 'body_md', 'A')))"),
        PG("select (select count(*) from public.question_parts) || '/' || (select count(*) from public.question_part_hints) || '/' || (select count(*) from public.question_part_solutions)")], 'val=1/0/1')
    t('S9 an id from another question is refused', None, 'postgres', [S(A1, save()),
        PG(f"insert into public.question_parts (id, question_id, position) values ('{P}e1', '{P}f2', 0)"),
        S(A1, f"select public.save_question_parts('{F1}', '[{{\"id\": \"{P}e1\", \"body_md\": \"x\"}}]'::jsonb)")], J(ok=False, reason='bad_part'))
    t('S10 empty list = back to a plain question', None, 'postgres', [S(A1, save()), S(A1, save(parts='[]')), PG("select count(*) from public.question_parts")], 'val=0')
    t('S11 too many parts refused', A1, 'authenticated', save(parts=json.dumps([{"body_md": str(i)} for i in range(27)])), J(ok=False, reason='too_many'))
    t('S12 direct insert into parts refused', A1, 'authenticated', f"insert into public.question_parts (question_id, position) values ('{F1}', 0)", 'err=42501:')
    t('S13 hint level removed on resave', None, 'postgres', [S(A1, save()),
        S(A1, f"select public.save_question_parts('{F1}', jsonb_build_array(jsonb_build_object('id', {first_part}, 'body_md', 'A', 'hints', '[{{\"level\":1,\"content_md\":\"only\"}}]'::jsonb)))"),
        PG("select string_agg(content_md, ',') from public.question_part_hints")], 'val=only')
    # ---------- read ----------
    t('R1 owner reads parts', None, 'postgres', [S(A1, save()), S(A1, "select * from public.question_parts")], 'rows=2')
    t('R2 other teacher reads none', None, 'postgres', [S(A1, save()), S(A2, "select * from public.question_parts")], 'rows=0')
    t('R3 student reads no bank parts', None, 'postgres', [S(A1, save()), S(B1, "select * from public.question_parts")], 'rows=0')
    t('R4 student reads no bank part solutions', None, 'postgres', [S(A1, save()), S(B1, "select * from public.question_part_solutions")], 'rows=0')
    t('R5 owner reads part solutions', None, 'postgres', [S(A1, save()), S(A1, "select * from public.question_part_solutions")], 'rows=2')
    # ---------- publish ----------
    t('P1 publish ok', None, 'postgres', [S(A1, save()), S(A1, PUB('91'))], J(ok=True))
    t('P2 two parent rows + two part rows', None, 'postgres', [S(A1, save()), S(A1, PUB('91')),
        PG(f"select count(*) filter (where parent_id is null) || '+' || count(*) filter (where parent_id is not null) from public.assignment_questions where assignment_id = {u('91')}")], 'val=2+2')
    t('P3 parent of a parts question carries no secrets', None, 'postgres', [S(A1, save()), S(A1, PUB('91')),
        PG(f"select hint_count || ':' || has_solution || ':' || has_final_answer || ':' || body_md || ':' || (select count(*) from public.assignment_question_hints where assignment_question_id = {u('81')}) from public.assignment_questions where id = {u('81')}")], 'val=0:false:false:גוף משותף:0')
    t('P4 part row snapshot', None, 'postgres', [S(A1, save()), S(A1, PUB('91')),
        PG(f"select body_md || ':' || hint_count || ':' || has_solution || ':' || has_final_answer || ':' || coalesce(part_label,'-') || ':' || points || ':' || (parent_id = {u('81')}) from public.assignment_questions where id = {CHILD(0)}")], 'val=סעיף א:2:true:true:-:10.00:true')
    t('P5 part secrets snapshotted', None, 'postgres', [S(A1, save()), S(A1, PUB('91')),
        PG(f"select (select count(*) from public.assignment_question_hints where assignment_question_id = {CHILD(0)}) || ':' || (select content_md from public.assignment_question_answers where assignment_question_id = {CHILD(0)}) || ':' || (select count(*) from public.assignment_question_answers where assignment_question_id = {CHILD(1)})")], 'val=2:x=2:0')
    t('P6 plain question unchanged (hints, solution, answer)', None, 'postgres', [S(A1, save()), S(A1, PUB('91')),
        PG(f"select hint_count || ':' || has_solution || ':' || has_final_answer from public.assignment_questions where id = {u('82')}")], 'val=1:true:true')
    t('P7 without parts, F1 publishes as before', None, 'postgres', [S(A1, PUB('91')),
        PG(f"select hint_count || ':' || has_final_answer || ':' || (select count(*) from public.assignment_questions where parent_id is not null) from public.assignment_questions where id = {u('81')}")], 'val=1:true:0')
    t('P8 student reads all 4 rows', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(B1, f"select * from public.assignment_questions where assignment_id = {u('91')}")], 'rows=4')
    t('P9 student cannot read part answer before submission', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(B1, "select * from public.assignment_question_answers")], 'rows=0')
    t('P10 student reveals a hint of a part', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(B1, f"select public.reveal_hint({CHILD(0)})")], J(ok=True))
    t('P11 part final answer locked before submission', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(B1, f"select public.reveal_answer({CHILD(0)})")], J(ok=False))
    t('P12 bank edit after publish does not change the snapshot', None, 'postgres', [S(A1, save()), S(A1, PUB('91')),
        S(A1, f"select public.save_question_parts('{F1}', jsonb_build_array(jsonb_build_object('id', {first_part}, 'body_md', 'שונה')))"),
        PG(f"select count(*) || ':' || min(body_md) from public.assignment_questions where parent_id = {u('81')}")], 'val=2:סעיף א')
    t('P13 language status lists top-level only', None, 'postgres', [S(A1, save()), S(A1, PUB('91')),
        S(A1, f"select jsonb_array_length(public.assignment_language_status({u('91')}) -> 'items')")], 'val=2')
    # ---------- submit ----------
    t('U1 partial count = plain question + each part', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(B1, f"select public.submit_assignment({u('91')})")], J(ok=False, reason='partial_needs_confirm', answered=0, total=3))
    t('U2 answering the parent row does not count', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), ans_submitted(u('81')), S(B1, f"select public.submit_assignment({u('91')})")], J(answered=0, total=3))
    t('U3 answers on parts count', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), ans_submitted(CHILD(0)), ans_submitted(CHILD(1)), ans_submitted(u('82')), S(B1, f"select public.submit_assignment({u('91')})")], J(ok=True, answered=3, total=3))
    t('U4 after submission, part answer opens', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(B1, f"select public.submit_assignment({u('91')}, true)"), S(B1, f"select public.reveal_answer({CHILD(0)})")], J(ok=True))
    # ---------- gates on a guided assignment ----------
    t('G1 after_question_done: one part sent is not enough', None, 'postgres', [S(A1, save()), S(A1, PUB('92')), ans_submitted(CHILD2(0)), S(B1, f"select public.reveal_answer({CHILD2(0)})")], J(ok=False))
    t('G2 after_question_done: all parts sent opens', None, 'postgres', [S(A1, save()), S(A1, PUB('92')), ans_submitted(CHILD2(0)), ans_submitted(CHILD2(1)), S(B1, f"select public.reveal_answer({CHILD2(0)})")], J(ok=True))
    t('G3 after_part_done: this part sent opens its solution', None, 'postgres', [S(A1, save()), S(A1, PUB('92')), ans_submitted(CHILD2(0)), S(B1, f"select public.reveal_solution({CHILD2(0)})")], J(ok=True))
    t('G4 after_part_done: the other part stays closed', None, 'postgres', [S(A1, save()), S(A1, PUB('92')), ans_submitted(CHILD2(0)), S(B1, f"select public.reveal_solution({CHILD2(1)})")], J(ok=False))
    t('G5 progress per part', None, 'postgres', [S(A1, save()), S(A1, PUB('92')), S(B1, f"select public.report_progress({CHILD2(1)}, 'solved')")], J(ok=True, state='solved'))
    # ---------- unpublish / clone / constraints ----------
    t('N1 unpublish removes part rows', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(A1, UNPUB('91')), PG(f"select count(*) from public.assignment_questions where assignment_id = {u('91')}")], 'val=2')
    t('N2 republish after unpublish', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(A1, UNPUB('91')), S(A1, PUB('91')), PG(f"select count(*) from public.assignment_questions where assignment_id = {u('91')}")], 'val=4')
    t('N3 unpublish refused once a student worked on a part', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(B1, f"select public.reveal_hint({CHILD(0)})"), S(A1, UNPUB('91'))], J(ok=False, reason='students_started'))
    t('N4 same question twice at top level still refused', A1, 'authenticated', f"insert into public.assignment_questions (assignment_id, question_id, position) values ({u('91')}, '{F1}', 5)", 'err=23505:assignment_questions_question_uq')
    t('N5 teacher cannot insert a part row directly', A1, 'authenticated', f"insert into public.assignment_questions (assignment_id, question_id, position, parent_id, part_id) values ({u('91')}, '{F1}', 0, {u('81')}, {u('81')})", 'err=42501:')
    t('N6 student cannot change part row ownership columns', None, 'postgres', [S(A1, save()), S(A1, PUB('91')), S(B1, f"update public.assignment_questions set parent_id = null where id = {CHILD(0)}")], 'err=42501:')
    # ---------- part images ----------
    addimg = lambda n, part=first_part: S(A1, f"select public.add_part_image({part}, '{path(A1, F1, n)}', 'alt', 800, 600)")
    t('I1 owner adds a part image', None, 'postgres', [S(A1, save()), addimg(1)], J(ok=True, position=0))
    t('I2 limit 3 per part', None, 'postgres', [S(A1, save()), addimg(1), addimg(2), addimg(3), addimg(4)], J(ok=False, reason='limit'))
    t('I3 other teacher refused', None, 'postgres', [S(A1, save()), S(A2, f"select public.add_part_image({first_part}, '{path(A1, F1, 1)}')")], 'err=P0002:Part not found')
    t('I4 path outside the question refused', None, 'postgres', [S(A1, save()), S(A1, f"select public.add_part_image({first_part}, '{A1}/{F2}/{IMG}1.png')")], J(ok=False, reason='bad_path'))
    t('I5 image file not deletable while used by a part', None, 'postgres', [S(A1, save()), addimg(1), S(A1, f"select private.question_image_deletable('{path(A1, F1, 1)}')::text")], 'val=false')
    t('I6 publish snapshots part image; student may read the file', None, 'postgres', [S(A1, save()), addimg(1), S(A1, PUB('91')),
        S(B1, f"select private.student_sees_question_image('{path(A1, F1, 1)}')::text")], 'val=true')
    t('I7 removing a part reports its image file', None, 'postgres', [S(A1, save()), addimg(1),
        S(A1, f"select public.save_question_parts('{F1}', '[]'::jsonb) -> 'removed_images' -> 0 ->> 'deletable'")], 'val=true')
    t('I8 remove_part_image shifts the rest', None, 'postgres', [S(A1, save()), addimg(1), addimg(2),
        S(A1, "select public.remove_part_image((select id from public.question_part_images where position = 0))"), PG("select string_agg(position::text, ',') from public.question_part_images")], 'val=0')
    t('I9 student cannot read bank part images', None, 'postgres', [S(A1, save()), addimg(1), S(B1, "select * from public.question_part_images")], 'rows=0')
    r.run(T); r.finish()

if __name__ == '__main__':
    main()
