"""Local tests for M19 (images inside solutions). LOCAL replica only: build with STOP_BEFORE=20261229000100, then
python3 -I docs/db/tests/m19_tests.py"""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

MIG = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations', '20261229000100_solution_images.sql')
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
    {"label": "", "body_md": "סעיף א", "points": 10, "hints": [], "solution": {"explanation_md": "הסבר א", "final_answer_md": "x=2"}},
    {"label": "", "body_md": "סעיף ב", "hints": [], "solution": {"explanation_md": "הסבר ב"}},
])
SAVE = S(A1, f"select public.save_question_parts('{F1}', '{PARTS}'::jsonb)")
PUB = S(A1, f"select public.publish_assignment({u('91')})")
UNPUB = S(A1, f"select public.unpublish_assignment({u('91')})")
PART0 = f"(select id from public.question_parts where question_id = '{F1}' and position = 0)"
CHILD0 = f"(select id from public.assignment_questions where assignment_id = {u('91')} and parent_id is not null and position = 0)"
def addq(n, q=F2, who=A1): return S(who, f"select public.add_solution_image('{q}', null, '{path(A1, q, n)}', 'גרף', 800, 600)")
def addp(n, who=A1, part=PART0): return S(who, f"select public.add_solution_image('{F1}', {part}, '{path(A1, F1, n)}', 'גרף', 800, 600)")
MARK = S(B1, f"select public.report_progress(q.id, 'solved') from public.assignment_questions q where q.assignment_id = {u('91')} and not exists (select 1 from public.assignment_questions c where c.parent_id = q.id)")
SUBMIT = S(B1, f"select public.submit_assignment({u('91')}, true)")

def build(r):
    r.apply(MIG)
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2');
    insert into public.questions (id, owner_id, course_id, title, body_md, status, question_type) values
      ({u('f1')},{u('a1')},{u('c1')},'Q1','גוף משותף','ready','text'), ({u('f2')},{u('a1')},{u('c1')},'Q2','שאלה רגילה','ready','text');
    insert into public.question_solutions (question_id, solution_code, explanation_md, final_answer_md) values ({u('f2')}, '', 'פתרון', '7');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b2')},'active');
    insert into public.assignments (id, owner_id, course_id, title, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level) values
      ({u('91')},{u('a1')},{u('c1')},'g1','submission','full_solution',true,true,true,'after_submission','after_submission','full');
    insert into public.assignment_questions (id, assignment_id, question_id, position) values ({u('81')},{u('91')},{u('f1')},1), ({u('82')},{u('91')},{u('f2')},2);
    insert into public.assignment_students (assignment_id, student_id) values ({u('91')},{u('b1')});
    grant usage on schema storage to authenticated; grant select on storage.objects to authenticated; alter table storage.objects enable row level security;
    {obj(A1, F2, 1)}; {obj(A1, F2, 2)}; {obj(A1, F2, 3)}; {obj(A1, F2, 4)}; {obj(A1, F1, 5)}; {obj(A1, F1, 6)};
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    sees = lambda who, n, q=F2: S(who, f"select private.sees_solution_image('{path(A1, q, n)}')::text")
    files = lambda who, n, q=F2: S(who, f"select count(*) from storage.objects where name = '{path(A1, q, n)}'")
    # ---------- bank ----------
    t('B1 owner adds to a question solution', None, 'postgres', [addq(1)], J(ok=True, position=0))
    t('B2 owner adds to a part solution', None, 'postgres', [SAVE, addp(5)], J(ok=True, position=0))
    t('B3 limit 3', None, 'postgres', [addq(1), addq(2), addq(3), addq(4)], J(ok=False, reason='limit'))
    t('B4 other teacher refused', None, 'postgres', [addq(1, who=A2)], 'err=P0002:Question not found')
    t('B5 student refused', None, 'postgres', [addq(1, who=B1)], 'err=P0002:Question not found')
    t('B6 part of another question refused', None, 'postgres', [SAVE, S(A1, f"select public.add_solution_image('{F2}', {PART0}, '{path(A1, F2, 1)}')")], 'err=P0002:Part not found')
    t('B7 path outside the question refused', None, 'postgres', [S(A1, f"select public.add_solution_image('{F2}', null, '{path(A1, F1, 5)}')")], J(ok=False, reason='bad_path'))
    t('B8 file not uploaded refused', None, 'postgres', [S(A1, f"select public.add_solution_image('{F2}', null, '{A1}/{F2}/{IMG}9.png')")], J(ok=False, reason='not_uploaded'))
    t('B9 insert at position 0 shifts', None, 'postgres', [addq(1), S(A1, f"select public.add_solution_image('{F2}', null, '{path(A1, F2, 2)}', '', null, null, 0::smallint)"),
        PG("select string_agg(right(path, 5) || '@' || position, ',' order by position) from public.question_solution_images")], 'val=2.png@0,1.png@1')
    t('B10 remove shifts the rest', None, 'postgres', [addq(1), addq(2), S(A1, "select public.remove_solution_image((select id from public.question_solution_images where position = 0))"),
        PG("select string_agg(right(path, 5) || '@' || position, ',') from public.question_solution_images")], 'val=2.png@0')
    t('B11 remove of a part image', None, 'postgres', [SAVE, addp(5), S(A1, "select public.remove_solution_image((select id from public.question_part_solution_images))")], J(ok=True, deletable=True))
    t('B12 update alt (both tables)', None, 'postgres', [SAVE, addq(1), addp(5),
        S(A1, "select public.update_solution_image((select id from public.question_solution_images), 'a')"),
        S(A1, "select public.update_solution_image((select id from public.question_part_solution_images), 'b')"),
        PG("select (select alt_text from public.question_solution_images) || (select alt_text from public.question_part_solution_images)")], 'val=ab')
    t('B13 other teacher cannot remove', None, 'postgres', [addq(1), S(A2, "select public.remove_solution_image((select id from public.question_solution_images))")], 'err=P0002:Image not found')
    t('B14 direct insert refused', A1, 'authenticated', f"insert into public.question_solution_images (question_id, owner_id, path, mime_type, size_bytes, position) values ('{F2}', '{A1}', 'x', 'image/png', 1, 0)", 'err=42501:')
    t('B15 student reads no bank rows', None, 'postgres', [addq(1), S(B1, "select * from public.question_solution_images")], 'rows=0')
    t('B16 owner reads bank rows', None, 'postgres', [addq(1), S(A1, "select * from public.question_solution_images")], 'rows=1')
    t('B17 file not deletable while in the bank', None, 'postgres', [addq(1), S(A1, f"select private.question_image_deletable('{path(A1, F2, 1)}')::text")], 'val=false')
    t('B18 removing a part reports its solution image file', None, 'postgres', [SAVE, addp(5),
        S(A1, f"select public.save_question_parts('{F1}', '[]'::jsonb) -> 'removed_images' -> 0 ->> 'path'")], f'val={path(A1, F1, 5)}')
    t('B19b import result counts (values)', None, 'postgres', [SAVE, addq(1), addp(5),
        PG(f"select (private.import_item_result('{F2}', true) ->> 'solution_images') || '/' || (private.import_item_result('{F1}', true) -> 'part_solution_images')::text")], 'val=1/[1, 0]')
    # ---------- publish / reveal ----------
    t('P1 publish copies question + part solution images', None, 'postgres', [SAVE, addq(1), addq(2), addp(5), PUB,
        PG(f"select (select count(*) from public.assignment_question_solution_images where assignment_question_id = {u('82')}) || '/' || (select count(*) from public.assignment_question_solution_images where assignment_question_id = {CHILD0}) || '/' || (select count(*) from public.assignment_question_solution_images)")], 'val=2/1/3')
    t('P2 parent row of a parts question gets none', None, 'postgres', [SAVE, addp(5), PUB,
        PG(f"select count(*) from public.assignment_question_solution_images where assignment_question_id = {u('81')}")], 'val=0')
    t('P3 student sees no row before reveal', None, 'postgres', [SAVE, addq(1), addp(5), PUB, S(B1, "select * from public.assignment_question_solution_images")], 'rows=0')
    t('P4 student cannot read the file before reveal', None, 'postgres', [addq(1), PUB, sees(B1, 1)], 'val=false')
    t('P5 storage hides the file before reveal', None, 'postgres', [addq(1), PUB, files(B1, 1)], 'val=0')
    t('P6a reveal result', None, 'postgres', [addq(1), PUB, MARK, SUBMIT, S(B1, f"select public.reveal_solution({u('82')})")], J(ok=True))
    t('P6b submit result', None, 'postgres', [addq(1), PUB, MARK, SUBMIT], J(ok=True))
    t('P6 after reveal the student sees the row', None, 'postgres', [addq(1), PUB, MARK, SUBMIT, S(B1, f"select public.reveal_solution({u('82')})"),
        S(B1, "select * from public.assignment_question_solution_images")], 'rows=1')
    t('P7 after reveal the file opens', None, 'postgres', [addq(1), PUB, MARK, SUBMIT, S(B1, f"select public.reveal_solution({u('82')})"), files(B1, 1)], 'val=1')
    t('P8 part: revealing one part shows only that part', None, 'postgres', [SAVE, addq(1), addp(5), PUB, MARK, SUBMIT, S(B1, f"select public.reveal_solution({CHILD0})"),
        S(B1, "select string_agg(right(path, 5), ',') from public.assignment_question_solution_images")], 'val=5.png')
    t('P9 other student never sees it', None, 'postgres', [addq(1), PUB, MARK, SUBMIT, S(B1, f"select public.reveal_solution({u('82')})"), files(B2, 1)], 'val=0')
    t('P10 owner reads the snapshot', None, 'postgres', [addq(1), PUB, S(A1, "select * from public.assignment_question_solution_images")], 'rows=1')
    t('P11 other teacher reads none', None, 'postgres', [addq(1), PUB, S(A2, "select * from public.assignment_question_solution_images")], 'rows=0')
    t('P12 bank edit after publish keeps the snapshot', None, 'postgres', [addq(1), PUB, addq(2),
        PG("select count(*) from public.assignment_question_solution_images")], 'val=1')
    t('P13 removing from bank: file kept while published', None, 'postgres', [addq(1), PUB,
        S(A1, "select public.remove_solution_image((select id from public.question_solution_images))")], J(ok=True, deletable=False))
    t('P14 unpublish clears the snapshot', None, 'postgres', [SAVE, addq(1), addp(5), PUB, UNPUB, PG("select count(*) from public.assignment_question_solution_images")], 'val=0')
    t('P15 republish copies again', None, 'postgres', [SAVE, addq(1), addp(5), PUB, UNPUB, PUB, PG("select count(*) from public.assignment_question_solution_images")], 'val=2')
    t('P16 body images unchanged by publish', None, 'postgres', [addq(1), PUB, PG("select count(*) from public.assignment_question_images")], 'val=0')
    t('P17 anon reads nothing', None, 'postgres', [addq(1), PUB, ('anon', None, "select * from public.assignment_question_solution_images")], 'err=42501:')
    r.run(T); r.finish()

if __name__ == '__main__':
    main()
