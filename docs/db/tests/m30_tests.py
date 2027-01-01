"""Local tests for M30 (live boards + the question beside the board). Runs against the LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m29_tests.py
Builds on m28_tests (M21 + M28 + fixtures: lesson LL live on K1 with code items I1, I2; draft LD on K1)."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'replica'))
sys.path.insert(0, HERE)
from sqltest import Runner
import m28_tests as m28

D = os.path.join(HERE, '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261231000300_live_boards.sql')
ROLLBACK = os.path.join(HERE, '..', 'rollback', '20261231000300_live_boards_rollback.sql')
u, S, PG = m28.u, m28.S, m28.PG
T1, T2, S1, S2, S3 = m28.T1, m28.T2, m28.S1, m28.S2, m28.S3
K1, K2, KP = m28.K1, m28.K2, m28.KP
LL, LD, I1, I2 = m28.LL, m28.LD, m28.I1, m28.I2
B1, BD = u('d8'), u('d9')          # board page on LL (live), board page on LD (draft)
Q1, Q2 = u('31'), u('32')          # question of T1 (with a part, images, hint, solution), question of T2
CLEAR = m28.CLEAR
MSGS = "select coalesce(string_agg((payload->>'t') || ':' || coalesce(payload->>'b', '') || '>' || coalesce(payload->>'r', '') || ':' || coalesce(jsonb_array_length(payload->'ops')::text, 'none'), ',' order by (payload->>'s')::int), '-') from realtime.messages where event = 'live'"
def PUSH(ops, item=B1): return f"select public.live_board_push({item}, $${ops}$$::jsonb)"
def BOARD(item=B1): return f"select public.live_board({item})"
def IDS(item=B1): return f"select coalesce(string_agg(x->>'id', ',' order by ord), '-') from jsonb_array_elements(public.live_board({item})->'objects') with ordinality t(x, ord)"
def OBJ(col, oid, item=B1): return f"select ({col})::text from public.live_board_objects where item_id = {item} and oid = '{oid}'"
STROKE = '{"o":"put","id":"s1","z":1,"v":{"k":"s","c":"#123","w":4,"p":[1,2,3,4]}}'

def build(r):
    m28.build(r)
    r.apply(os.path.join(D, '20261231000200_live_delete.sql'))   # M29 (delete a lesson), already in production
    r.apply(MIG)
    r.fixtures(f"""
    insert into public.live_lesson_items (id, lesson_id, position, kind, title, rev, is_public, public_rev)
      values ({B1}, {LL}, 2, 'board', 'board', 0, true, 0), ({BD}, {LD}, 1, 'board', 'draftboard', 0, false, 0);
    insert into public.questions (id, owner_id, course_id, title, body_md, question_type)
      values ({Q1}, {u('a1')}, {u('c1')}, 'Parabola', 'Find $x$', 'text'), ({Q2}, {u('a2')}, {u('c2')}, 'Other', 'secret', 'text');
    insert into public.question_hints (question_id, level, content_md) values ({Q1}, 1, 'HINTTEXT');
    insert into public.question_solutions (question_id, explanation_md) values ({Q1}, 'SOLUTIONTEXT');
    insert into public.question_parts (id, question_id, position, label, body_md) values ({u('41')}, {Q1}, 0, 'א', 'part a');
    insert into public.question_part_solutions (part_id, explanation_md, final_answer_md) values ({u('41')}, 'PARTSOL', 'FINAL');
    insert into public.question_images (question_id, owner_id, path, mime_type, size_bytes, width, height, position)
      values ({Q1}, {u('a1')}, 'qimg/one.png', 'image/png', 10, 100, 50, 0);
    insert into public.question_part_images (part_id, question_id, owner_id, path, mime_type, size_bytes, position)
      values ({u('41')}, {Q1}, {u('a1')}, 'qimg/part.png', 'image/png', 10, 0);
    delete from realtime.messages; select set_config('hevanti.rt_sent', '', true);
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # kinds and closed table
    t('K1 kind board allowed', None, 'postgres', f"select kind from public.live_lesson_items where id = {B1}", 'val=board')
    t('K2 unknown kind refused', None, 'postgres', f"update public.live_lesson_items set kind = 'video' where id = {B1}", 'err=23514:')
    t('K3 student cannot read the objects table', S1, 'authenticated', 'select * from public.live_board_objects', 'err=42501:')
    t('K4 teacher cannot write it directly', T1, 'authenticated', f"insert into public.live_board_objects (item_id, oid, obj) values ({B1}, 'x', '{{}}')", 'err=42501:')
    # pushing while live
    t('P1 put saves the object for teacher and students', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), PG(OBJ("(obj->>'k') || '/' || (pub->>'k') || '/' || pub_z", 's1'))], 'val=s/s/1')
    t('P2 push bumps rev and public rev', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), PG(f"select rev || '/' || public_rev from public.live_lesson_items where id = {B1}")], 'val=1/1')
    t('P3 one board message with ops, b = old rev', None, 'postgres', [CLEAR, S(T1, PUSH(f'[{STROKE}]')), PG(MSGS)], 'val=board:0>1:1')
    t('P4 pts appends points', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(T1, PUSH('[{"o":"pts","id":"s1","p":[5,6]}]')), PG(OBJ("(obj->'p')::text || (pub->'p')::text", 's1'))],
      'val=[1, 2, 3, 4, 5, 6][1, 2, 3, 4, 5, 6]')
    t('P5 pts on a missing object is ignored', T1, 'authenticated', PUSH('[{"o":"pts","id":"zz","p":[5,6]}]'), 'json={"ok": true}')
    t('P6 del removes it', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(T1, PUSH('[{"o":"del","id":"s1"}]')), PG("select count(*)::text from public.live_board_objects")], 'val=0')
    t('P7 clr removes all of the page only', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(T1, PUSH(f'[{STROKE}]', BD)), S(T1, PUSH('[{"o":"clr"}]')),
      PG("select count(*)::text from public.live_board_objects")], 'val=1')
    t('P8 a batch in order: put, pts, del of another', None, 'postgres', [S(T1, PUSH('[{"o":"put","id":"a","z":1,"v":{"k":"s","p":[]}},{"o":"put","id":"b","z":2,"v":{"k":"r"}},{"o":"pts","id":"a","p":[9,9]},{"o":"del","id":"b"}]')),
      PG(IDS())], 'val=a')
    t('P9 objects come in z order', None, 'postgres', [S(T1, PUSH('[{"o":"put","id":"a","z":5,"v":{"k":"r"}},{"o":"put","id":"b","z":2,"v":{"k":"r"}}]')), S(S1, IDS())], 'val=b,a')
    t('P10 student cannot push', S1, 'authenticated', PUSH(f'[{STROKE}]'), 'err=P0002:')
    t('P11 other teacher cannot push', T2, 'authenticated', PUSH(f'[{STROKE}]'), 'err=P0002:')
    t('P12 bad op refused, nothing changes', None, 'postgres', [S(T1, PUSH(f'[{STROKE},{{"o":"boom"}}]')), PG("select count(*)::text from public.live_board_objects")], 'val=0')
    t('P13 bad op answers invalid_input', T1, 'authenticated', PUSH('[{"o":"put","id":"bad id!","v":{}}]'), 'json={"ok": false, "reason": "invalid_input"}')
    t('P14 push to a code item refused', T1, 'authenticated', PUSH(f'[{STROKE}]', I1), 'json={"ok": false, "reason": "invalid_input"}')
    t('P15 empty batch refused', T1, 'authenticated', PUSH('[]'), 'json={"ok": false, "reason": "invalid_input"}')
    t('P16 too big object refused', T1, 'authenticated', PUSH('[{"o":"put","id":"x","v":{"k":"m","md":"' + 'a' * 130000 + '"}}]'), 'json={"ok": false, "reason": "too_long"}')
    t('P17 a big batch is announced without its ops', None, 'postgres', [CLEAR, S(T1, PUSH('[{"o":"put","id":"x","v":{"k":"m","md":"' + 'a' * 70000 + '"}}]')), PG(MSGS)], 'val=board:0>1:none')
    t('P18 ended lesson refuses', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'ended')"), S(T1, PUSH(f'[{STROKE}]'))], 'json={"ok": false, "reason": "ended"}')
    t('P19 put again replaces the object', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(T1, PUSH('[{"o":"put","id":"s1","z":3,"v":{"k":"r"}}]')), PG(OBJ("(obj->>'k') || (pub->>'k') || z", 's1'))], 'val=rr3')
    # reading
    t('R1 teacher reads the page', T1, 'authenticated', BOARD(), 'json={"ok": true, "rev": 0}')
    t('R2 student reads the live page', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(S1, BOARD())], 'json={"ok": true, "rev": 1}')
    t('R3 outsider cannot', S2, 'authenticated', BOARD(), 'json={"ok": false, "reason": "not_found"}')
    t('R4 student never reads a draft lesson page', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]', BD)), S(S1, BOARD(BD))], 'json={"ok": false, "reason": "not_found"}')
    t('R5 teacher reads the draft page', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]', BD)), S(T1, IDS(BD))], 'val=s1')
    t('R6 draft push sends nothing', None, 'postgres', [CLEAR, S(T1, PUSH(f'[{STROKE}]', BD)), PG(MSGS)], 'val=-')
    t('R7 anon cannot read', None, 'anon', BOARD(), 'err=42501:')
    t('R8 live_state does not carry the objects', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(S1, f"select (position('s1' in public.live_state({LL})::text) = 0)::text")], 'val=true')
    # pause: the teacher draws, students keep the old page until resume
    PAUSE = S(T1, f"select public.live_set_status({LL}, 'paused')")
    RESUME = S(T1, f"select public.live_set_status({LL}, 'live')")
    t('Z1 paused put is not public', None, 'postgres', [PAUSE, S(T1, PUSH(f'[{STROKE}]')), S(S1, IDS())], 'val=-')
    t('Z2 paused put: teacher sees it', None, 'postgres', [PAUSE, S(T1, PUSH(f'[{STROKE}]')), S(T1, IDS())], 'val=s1')
    t('Z3 paused push sends nothing', None, 'postgres', [PAUSE, CLEAR, S(T1, PUSH(f'[{STROKE}]')), PG(MSGS)], 'val=-')
    t('Z4 resume publishes', None, 'postgres', [PAUSE, S(T1, PUSH(f'[{STROKE}]')), RESUME, S(S1, IDS())], 'val=s1')
    t('Z5 paused delete: students still see it', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), PAUSE, S(T1, PUSH('[{"o":"del","id":"s1"}]')), S(S1, IDS())], 'val=s1')
    t('Z6 paused delete: teacher no longer sees it', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), PAUSE, S(T1, PUSH('[{"o":"del","id":"s1"}]')), S(T1, IDS())], 'val=-')
    t('Z7 resume removes it for students', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), PAUSE, S(T1, PUSH('[{"o":"del","id":"s1"}]')), RESUME, PG("select count(*)::text from public.live_board_objects")], 'val=0')
    t('Z8 paused put again after delete un-deletes', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), PAUSE, S(T1, PUSH('[{"o":"del","id":"s1"}]')), S(T1, PUSH(f'[{STROKE}]')), S(T1, IDS())], 'val=s1')
    t('Z9 paused clr keeps public, resume clears', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), PAUSE, S(T1, PUSH('[{"o":"clr"}]')), S(S1, IDS()), RESUME, S(S1, IDS())], 'val=-')
    t('Z10 paused pts not public', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), PAUSE, S(T1, PUSH('[{"o":"pts","id":"s1","p":[7,7]}]')), PG(OBJ("jsonb_array_length(obj->'p') || '/' || jsonb_array_length(pub->'p')", 's1'))], 'val=6/4')
    t('Z11 going live from draft publishes the board', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]', BD)), S(T1, f"select public.live_set_status({LL}, 'ended')"),
      S(T1, f"select public.live_set_status({LD}, 'live')"), S(S1, IDS(BD))], 'val=s1')
    # creating and copying pages
    t('C1 add a board page', None, 'postgres', [S(T1, f"select public.live_add_item({LL}, 'b2', 'java', '', 'board')"), PG(f"select string_agg(kind, ',' order by position) from public.live_lesson_items where lesson_id = {LL}")], 'val=code,code,board,board')
    t('C2 old call still makes a code item', None, 'postgres', [S(T1, f"select public.live_add_item({LL}, 'c3', 'java', 'x')"), PG(f"select kind from public.live_lesson_items where lesson_id = {LL} and title = 'c3'")], 'val=code')
    t('C3 bad kind refused', T1, 'authenticated', f"select public.live_add_item({LL}, 'x', 'java', '', 'video')", 'json={"ok": false, "reason": "invalid_input"}')
    t('C4 new lesson with a board page', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'ended')"),
      S(T1, f"select public.live_create('{K1}', 'math', 'java', '', 'live', null, null, 'board')"), PG(f"select string_agg(i.kind, ',') from public.live_lesson_items i join public.live_lessons l on l.id = i.lesson_id where l.title = 'math'")], 'val=board')
    t('C5 old live_create call still works', T1, 'authenticated', f"select public.live_create('{K1}', 'old', 'java', 'x', 'draft', null, null)", 'json={"ok": true}')
    t('C6 a lesson from an earlier one copies the drawing', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(T1, f"select public.live_set_status({LL}, 'ended')"),
      S(T1, f"select public.live_create('{K1}', 'again', 'java', '', 'live', {LL}, null)"),
      PG("select count(*)::text || '/' || count(pub)::text from public.live_board_objects o join public.live_lesson_items i on i.id = o.item_id join public.live_lessons l on l.id = i.lesson_id where l.title = 'again'")], 'val=1/1')
    t('C7 duplicate copies the drawing', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(T1, f"select public.live_duplicate_item({B1}, 'copy')"),
      PG(f"select count(*)::text from public.live_board_objects o join public.live_lesson_items i on i.id = o.item_id where i.title = 'copy' and o.pub is not null")], 'val=1')
    t('C8 deleting the page deletes its drawing', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(T1, f"select public.live_delete_item({B1})"), PG("select count(*)::text from public.live_board_objects")], 'val=0')
    # the question beside the board
    SIDE = lambda q=Q1, les=LL: f"select public.live_set_side({les}, {q})"
    STUDENT_SIDE = f"select (public.live_state({LL})->'lesson'->'side')::text"
    t('Q1 teacher shows own question', T1, 'authenticated', SIDE(), 'json={"ok": true}')
    t('Q2 student sees title, text, part, images', None, 'postgres', [S(T1, SIDE()), S(S1, f"select (public.live_state({LL})->'lesson'->'side'->>'title') || '|' || (public.live_state({LL})->'lesson'->'side'->'parts'->0->>'body') || '|' || jsonb_array_length(public.live_state({LL})->'lesson'->'side'->'paths')")],
      'val=Parabola|part a|2')
    for word in ('HINTTEXT', 'SOLUTIONTEXT', 'PARTSOL', 'FINAL'):
        t(f'Q3 never {word}', None, 'postgres', [S(T1, SIDE()), S(S1, f"select (position('{word}' in public.live_state({LL})::text) = 0)::text")], 'val=true')
    t('Q4 someone else\'s question refused', T1, 'authenticated', SIDE(Q2), 'json={"ok": false, "reason": "not_found"}')
    t('Q5 student cannot set it', S1, 'authenticated', SIDE(), 'err=P0002:')
    t('Q6 hide = null', None, 'postgres', [S(T1, SIDE()), S(T1, SIDE('null')), S(S1, STUDENT_SIDE)], 'val=None || val=null')
    t('Q7 live: students get a meta message', None, 'postgres', [CLEAR, S(T1, SIDE()), PG(m28.SENT)], f'val=l:{K1}>meta#1')
    t('Q8 paused: students keep the old side until resume', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, SIDE()), S(S1, STUDENT_SIDE)], 'val=None || val=null')
    t('Q9 resume publishes the side', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, SIDE()), S(T1, f"select public.live_set_status({LL}, 'live')"),
      S(S1, f"select public.live_state({LL})->'lesson'->'side'->>'title'")], 'val=Parabola')
    t('Q10 teacher sees the paused side', None, 'postgres', [S(T1, f"select public.live_set_status({LL}, 'paused')"), S(T1, SIDE()), S(T1, f"select public.live_state({LL})->'lesson'->'side'->>'title'")], 'val=Parabola')
    # storage: board images
    BOARDPATH = lambda les=LL, cls=K1: f"{cls}/{les[1:-7]}/0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f.webp"
    t('S1 teacher may upload to own lesson', T1, 'authenticated', f"select private.live_board_upload_ok('{BOARDPATH()}')::text", 'val=true')
    t('S2 student may not upload', S1, 'authenticated', f"select private.live_board_upload_ok('{BOARDPATH()}')::text", 'val=false')
    t('S3 other teacher may not upload', T2, 'authenticated', f"select private.live_board_upload_ok('{BOARDPATH()}')::text", 'val=false')
    t('S4 lesson of another class in the path: no', T1, 'authenticated', f"select private.live_board_upload_ok('{BOARDPATH(cls=K2)}')::text", 'val=false')
    t('S5 bad path: no', T1, 'authenticated', f"select private.live_board_upload_ok('{K1}/x/../y.webp')::text", 'val=false')
    t('S6 student reads live lesson image', S1, 'authenticated', f"select private.live_board_readable('{BOARDPATH()}')::text", 'val=true')
    t('S7 student never reads a draft lesson image', S1, 'authenticated', f"select private.live_board_readable('{BOARDPATH(LD)}')::text", 'val=false')
    t('S8 outsider reads nothing', S2, 'authenticated', f"select private.live_board_readable('{BOARDPATH()}')::text", 'val=false')
    t('S9 exe extension refused', T1, 'authenticated', f"select private.live_board_upload_ok('{BOARDPATH()[:-5]}.exe')::text", 'val=false')
    t('S10 four new storage policies, each limited to its bucket', None, 'postgres',
      "select count(*)::text from pg_policies where schemaname = 'storage' and tablename = 'objects' and (policyname like 'live-board:%' and coalesce(qual, with_check) like '%live-board%' or policyname = 'question-images: live lesson shows the question' and qual like '%question-images%')", 'val=4')
    # storage: the shown question's images
    t('S11 student reads the shown question image', None, 'postgres', [S(T1, SIDE()), S(S1, "select private.live_question_image_ok('qimg/part.png')::text")], 'val=true')
    t('S12 not before it is shown', S1, 'authenticated', "select private.live_question_image_ok('qimg/one.png')::text", 'val=false')
    t('S13 outsider never', None, 'postgres', [S(T1, SIDE()), S(S2, "select private.live_question_image_ok('qimg/one.png')::text")], 'val=false')
    t('S14 other paths never', None, 'postgres', [S(T1, SIDE()), S(S1, "select private.live_question_image_ok('qimg/other.png')::text")], 'val=false')
    t('S15 hidden again: no', None, 'postgres', [S(T1, SIDE()), S(T1, SIDE('null')), S(S1, "select private.live_question_image_ok('qimg/one.png')::text")], 'val=false')
    t('S16 bucket made', None, 'postgres', "select public::text || '/' || file_size_limit from storage.buckets where id = 'live-board'", 'val=false/5242880')
    # the old M28 behaviour still holds
    t('O1 code push still works', T1, 'authenticated', "select public.live_push(" + I1 + ", 'X')", 'json={"ok": true, "rev": 2}')
    t('O2 live_state still answers', S1, 'authenticated', f"select public.live_state({LL})", 'json={"ok": true, "can_manage": false}')
    t('O4 deleting a lesson deletes its drawing (M29 + M30)', None, 'postgres', [S(T1, PUSH(f'[{STROKE}]')), S(T1, f"select public.live_delete({LL})"), PG("select count(*)::text from public.live_board_objects")], 'val=0')
    t('O3 ledger row', None, 'postgres', "select name from private.applied_migrations where version = '20261231000300'", 'val=live_boards')
    r.run(T)
    # rollback leaves M28 as it was
    if os.path.exists(ROLLBACK):
        r.cur.execute('savepoint rb')
        r.apply(ROLLBACK)
        RB = [
            ('B1 table gone', None, 'postgres', "select to_regclass('public.live_board_objects')::text", 'val=None'),
            ('B2 old live_create back', T1, 'authenticated', f"select public.live_create('{K1}', 'old', 'java', 'x', 'draft', null, null)", 'json={"ok": true}'),
            ('B3 board items gone', None, 'postgres', "select count(*)::text from public.live_lesson_items where kind = 'board'", 'val=0'),
            ('B4 ledger row gone', None, 'postgres', "select count(*)::text from private.applied_migrations where version = '20261231000300'", 'val=0'),
            ('B5 kind check back to code only', None, 'postgres', f"update public.live_lesson_items set kind = 'board' where id = {I1}", 'err=23514:'),
            ('B6 live_state without side', T1, 'authenticated', f"select (public.live_state({LL})->'lesson' ? 'side')::text", 'val=false'),
        ]
        r.run(RB)
    r.finish()

if __name__ == '__main__':
    main()
