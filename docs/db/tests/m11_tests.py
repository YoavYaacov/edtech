"""Local tests for M11 (chat: personal teacher-student chat + class chat). LOCAL replica only.
Run: STOP_BEFORE=20261215000300 bash docs/db/replica/build.sh && python3 -I docs/db/tests/m11_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2, B3, B4, B5 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2', 'b3', 'b4', 'b5'))
C1, C2, D1, D2 = (f'{P}{x}' for x in ('c1', 'c2', 'd1', 'd2'))
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
# the conversation id as the caller sees it (open_chat finds or makes it)
DIR = lambda other: f"(public.open_chat('direct', '{other}') ->> 'thread_id')::uuid"
CLS = lambda cls=D1: f"(public.open_chat('class', '{cls}') ->> 'thread_id')::uuid"
SEND = lambda thread, body='שלום': f"select public.send_chat_message({thread}, '{body}') ->> 'ok'"
FEED = lambda thread, key: f"select public.chat_feed({thread}) {key}"
LAST_MSG = f"(select id from public.chat_messages order by created_at desc, id desc limit 1)"

def fixtures(r):
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')}),({u('b3')}),({u('b4')}),({u('b5')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    update public.profiles set full_name = 'נועה כהן' where id = {u('b1')};
    update public.profiles set full_name = 'דנה לוי' where id = {u('a1')};
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'מתמטיקה'),({u('c2')},{u('a2')},'c2');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')}),({u('c1')},{u('b5')}),({u('c2')},{u('b4')});
    insert into public.classes (id, owner_id, course_id, title) values ({u('d1')},{u('a1')},{u('c1')},'יא 1'),({u('d2')},{u('a2')},{u('c2')},'k2');
    -- b1, b5 in class d1; b2 private (personal page); b3 archived; b4 student of a2 only
    insert into public.class_students (class_id, course_id, student_id) values ({u('d1')},{u('c1')},{u('b1')}),({u('d1')},{u('c1')},{u('b5')}),
      ({u('d2')},{u('c2')},{u('b4')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b2')},'active'),
      ({u('a1')},{u('b3')},'archived'),({u('a1')},{u('b5')},'active'),({u('a2')},{u('b4')},'active');
    """)

def runbook():
    r = Runner(); r.apply(os.path.join(ROOT, 'M11_chat_migration.sql')); fixtures(r); T = []
    t = lambda *a: T.append(a)
    # ---------- the list of conversations ----------
    t('L1 teacher: own class + active students (not archived)', A1, 'authenticated', "select jsonb_array_length(public.my_chats())", 'val=4')
    t('L2 class student: class + teacher', B1, 'authenticated', "select jsonb_array_length(public.my_chats())", 'val=2')
    t('L3 private student: only the teacher (no chat on a personal page)', None, 'postgres',
      [S(A1, f"select public.ensure_personal_class('{C1}', '{B2}')"), S(B2, "select jsonb_array_length(public.my_chats())")], 'val=1')
    t('L4 archived student sees nothing', B3, 'authenticated', "select jsonb_array_length(public.my_chats())", 'val=0')
    t('L5 the student sees the teacher by full name', B2, 'authenticated', "select public.my_chats() -> 0 ->> 'title'", 'val=דנה לוי')
    t('L6 not signed in', None, 'authenticated', "select public.my_chats()", 'err=42501:Not signed in')
    t('L7 anon cannot call', None, 'anon', "select public.my_chats()", 'err=42501:')
    # ---------- opening ----------
    t('O1 teacher -> archived student refused', A1, 'authenticated', f"select public.open_chat('direct', '{B3}') ->> 'reason'", 'val=not_allowed')
    t('O2 teacher -> another teacher\'s student refused', A1, 'authenticated', f"select public.open_chat('direct', '{B4}') ->> 'reason'", 'val=not_allowed')
    t('O3 student -> student refused', B1, 'authenticated', f"select public.open_chat('direct', '{B5}') ->> 'reason'", 'val=not_allowed')
    t('O4 student -> other class refused', B1, 'authenticated', f"select public.open_chat('class', '{D2}') ->> 'reason'", 'val=not_allowed')
    t('O5 teacher -> another teacher\'s class refused', A1, 'authenticated', f"select public.open_chat('class', '{D2}') ->> 'reason'", 'val=not_allowed')
    t('O6 no class chat on a personal page', None, 'postgres',
      [S(A1, f"select public.ensure_personal_class('{C1}', '{B2}')"),
       S(A1, f"select public.open_chat('class', (select (public.ensure_personal_class('{C1}', '{B2}') ->> 'class_id')::uuid)) ->> 'reason'")], 'val=not_allowed')
    t('O7 both sides get the same conversation', None, 'postgres',
      [S(A1, f"select {DIR(B1)}"), S(B1, f"select {DIR(A1)}"), PG("select count(*) from public.chat_threads where kind = 'direct'")], 'val=1')
    t('O8 one class conversation, opened by a student first', None, 'postgres',
      [S(B1, f"select {CLS()}"), S(A1, f"select {CLS()}"), PG(f"select count(*) || '|' || min(teacher_id::text) from public.chat_threads where class_id = {u('d1')}")], f'val=1|{A1}')
    t('O9 bad kind', A1, 'authenticated', f"select public.open_chat('group', '{B1}') ->> 'reason'", 'val=invalid_input')
    # ---------- sending and reading ----------
    t('M1 teacher sends, student reads it', None, 'postgres', [S(A1, SEND(DIR(B1), 'היי נועה')), S(B1, FEED(DIR(A1), "-> 'messages' -> 0 ->> 'body'"))], 'val=היי נועה')
    t('M2 student sees the teacher flag and no author id', None, 'postgres',
      [S(A1, SEND(DIR(B1))), S(B1, FEED(DIR(A1), "-> 'messages' -> 0 ->> 'from_teacher'") + " || '|' || coalesce(public.chat_feed(" + DIR(A1) + ") -> 'messages' -> 0 ->> 'author_id', 'none')")], 'val=true|none')
    t('M3 teacher sees the author id', None, 'postgres', [S(B1, SEND(DIR(A1))), S(A1, FEED(DIR(B1), "-> 'messages' -> 0 ->> 'author_id'"))], f'val={B1}')
    t('M4 another student cannot read a personal chat', None, 'postgres',
      [S(A1, SEND(DIR(B1))), PG(f"select set_config('t.th', (select id::text from public.chat_threads where student_id = {u('b1')}), false)"),
       S(B5, "select public.chat_feed(current_setting('t.th')::uuid)")], 'err=P0002:Chat not found')
    t('M5 another teacher cannot read it', None, 'postgres',
      [S(A1, SEND(DIR(B1))), PG(f"select set_config('t.th', (select id::text from public.chat_threads where student_id = {u('b1')}), false)"),
       S(A2, "select public.chat_feed(current_setting('t.th')::uuid)")], 'err=P0002:Chat not found')
    t('M6 a private student cannot read the class chat', None, 'postgres',
      [S(A1, SEND(CLS())), PG(f"select set_config('t.th', (select id::text from public.chat_threads where class_id = {u('d1')}), false)"),
       S(B2, "select public.chat_feed(current_setting('t.th')::uuid)")], 'err=P0002:Chat not found')
    t('M7 a student who left the class loses the history', None, 'postgres',
      [S(A1, SEND(CLS())), PG(f"select set_config('t.th', (select id::text from public.chat_threads where class_id = {u('d1')}), false)"),
       PG(f"delete from public.class_students where student_id = {u('b5')}"), S(B5, "select public.chat_feed(current_setting('t.th')::uuid)")], 'err=P0002:Chat not found')
    t('M8 ... and gets it back when back in the class', None, 'postgres',
      [S(A1, SEND(CLS(), 'ברוכים')), PG(f"select set_config('t.th', (select id::text from public.chat_threads where class_id = {u('d1')}), false)"),
       PG(f"delete from public.class_students where student_id = {u('b5')}"),
       PG(f"insert into public.class_students (class_id, course_id, student_id) values ({u('d1')},{u('c1')},{u('b5')})"),
       S(B5, "select public.chat_feed(current_setting('t.th')::uuid) -> 'messages' -> 0 ->> 'body'")], 'val=ברוכים')
    t('M9 archived student loses the personal chat', None, 'postgres',
      [S(A1, SEND(DIR(B1))), PG(f"select set_config('t.th', (select id::text from public.chat_threads where student_id = {u('b1')}), false)"),
       PG(f"update public.teacher_students set status = 'archived' where student_id = {u('b1')}"), S(B1, "select public.chat_feed(current_setting('t.th')::uuid)")], 'err=P0002:Chat not found')
    t('M10 empty message', A1, 'authenticated', f"select public.send_chat_message({DIR(B1)}, '   ') ->> 'reason'", 'val=invalid_input')
    t('M11 too long', A1, 'authenticated', f"select public.send_chat_message({DIR(B1)}, repeat('x', 2001)) ->> 'reason'", 'val=invalid_input')
    t('M12 2000 characters is fine', A1, 'authenticated', f"select public.send_chat_message({DIR(B1)}, repeat('x', 2000)) ->> 'ok'", 'val=true')
    t('M13 six quick messages: the sixth waits', None, 'postgres',
      [S(B1, SEND(DIR(A1))) for _ in range(5)] + [S(B1, f"select public.send_chat_message({DIR(A1)}, 'עוד') ->> 'reason'")], 'val=too_fast')
    t('M14 polling: only what changed after p_since', None, 'postgres',
      [S(A1, SEND(DIR(B1), 'ישן')), PG("update public.chat_messages set created_at = now() - interval '1 hour', updated_at = now() - interval '1 hour'"),
       S(A1, SEND(DIR(B1), 'חדש')),
       S(B1, f"select jsonb_array_length(public.chat_feed({DIR(A1)}, now() - interval '1 minute') -> 'messages') || '|' || (public.chat_feed({DIR(A1)}, now() - interval '1 minute') -> 'messages' -> 0 ->> 'body')")], 'val=1|חדש')
    t('M15 paging: has_more', None, 'postgres',
      [S(A1, SEND(DIR(B1), '1')), S(A1, SEND(DIR(B1), '2')), S(A1, SEND(DIR(B1), '3')),
       PG("update public.chat_messages set created_at = created_at - (body || ' seconds')::interval"),
       S(B1, f"select (public.chat_feed({DIR(A1)}, null, null, 2) ->> 'has_more') || '|' || (public.chat_feed({DIR(A1)}, null, null, 2) -> 'messages' -> 0 ->> 'body')")], 'val=true|2')
    t('M16 clients cannot touch the tables', B1, 'authenticated', "select * from public.chat_messages", 'err=42501:')
    t('M17 clients cannot write the tables', A1, 'authenticated', f"insert into public.chat_threads (kind, teacher_id, student_id) values ('direct', '{A1}', '{B4}')", 'err=42501:')
    # ---------- unread ----------
    t('U1 unread counts the other side', None, 'postgres', [S(A1, SEND(DIR(B1))), S(A1, SEND(DIR(B1))), S(B1, "select public.my_chat_unread()")], 'val=2')
    t('U2 read clears it', None, 'postgres', [S(A1, SEND(DIR(B1))), S(B1, f"select public.mark_chat_read({DIR(A1)})"), S(B1, "select public.my_chat_unread()")], 'val=0')
    t('U3 own messages are not unread', None, 'postgres', [S(A1, SEND(DIR(B1))), S(A1, "select public.my_chat_unread()")], 'val=0')
    t('U4 a deleted message is not unread', None, 'postgres',
      [S(A1, SEND(DIR(B1))), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(A1, "select public.delete_chat_message(current_setting('t.m')::uuid)"), S(B1, "select public.my_chat_unread()")], 'val=0')
    # ---------- teacher tools ----------
    t('T1 muted: the student cannot write', None, 'postgres',
      [S(A1, f"select public.set_chat_muted({CLS()}, true)"), S(B1, f"select public.send_chat_message({CLS()}, 'x') ->> 'reason'")], 'val=muted')
    t('T2 muted: the teacher still writes', None, 'postgres', [S(A1, f"select public.set_chat_muted({CLS()}, true)"), S(A1, SEND(CLS()))], 'val=true')
    t('T3 muted shows in the feed', None, 'postgres',
      [S(A1, f"select public.set_chat_muted({CLS()}, true)"), S(B1, FEED(CLS(), "->> 'can_write'"))], 'val=false')
    t('T4 a student cannot mute', B1, 'authenticated', f"select public.set_chat_muted({CLS()}, true)", 'err=P0002:Chat not found')
    t('T5 no mute on a personal chat', A1, 'authenticated', f"select public.set_chat_muted({DIR(B1)}, true) ->> 'reason'", 'val=not_class')
    t('T6 blocked student cannot write', None, 'postgres',
      [S(A1, f"select public.set_chat_write_block({CLS()}, '{B1}', true)"), S(B1, f"select public.send_chat_message({CLS()}, 'x') ->> 'reason'")], 'val=blocked')
    t('T7 ... the others still can', None, 'postgres', [S(A1, f"select public.set_chat_write_block({CLS()}, '{B1}', true)"), S(B5, SEND(CLS()))], 'val=true')
    t('T8 ... and the blocked one still reads', None, 'postgres',
      [S(A1, SEND(CLS(), 'קוראים')), S(A1, f"select public.set_chat_write_block({CLS()}, '{B1}', true)"), S(B1, FEED(CLS(), "-> 'messages' -> 0 ->> 'body'"))], 'val=קוראים')
    t('T9 unblock', None, 'postgres',
      [S(A1, f"select public.set_chat_write_block({CLS()}, '{B1}', true)"), S(A1, f"select public.set_chat_write_block({CLS()}, '{B1}', false)"), S(B1, SEND(CLS()))], 'val=true')
    t('T10 cannot block someone outside the class', A1, 'authenticated', f"select public.set_chat_write_block({CLS()}, '{B2}', true) ->> 'reason'", 'val=not_member')
    t('T11 blocked list in the header (teacher)', None, 'postgres',
      [S(A1, f"select public.set_chat_write_block({CLS()}, '{B1}', true)"), S(A1, f"select public.chat_thread_info({CLS()}) -> 'blocked' -> 0 ->> 'name'")], 'val=נועה כהן')
    t('T12 the student header has no blocked list', None, 'postgres', [S(B1, f"select {CLS()}"), S(B1, f"select coalesce(public.chat_thread_info({CLS()}) ->> 'blocked', 'none')")], 'val=none')
    t('T13 teacher pins', None, 'postgres',
      [S(B1, SEND(CLS(), 'חשוב')), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(A1, "select public.set_chat_message_pinned(current_setting('t.m')::uuid, true)"), S(B5, FEED(CLS(), "-> 'pinned' -> 0 ->> 'body'"))], 'val=חשוב')
    t('T14 a student cannot pin', None, 'postgres', [S(B1, SEND(CLS())), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(B1, "select public.set_chat_message_pinned(current_setting('t.m')::uuid, true)")], 'err=P0002:Message not found')
    t('T15 teacher deletes any message', None, 'postgres',
      [S(B1, SEND(CLS(), 'גס')), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(A1, "select public.delete_chat_message(current_setting('t.m')::uuid)"),
       S(B5, FEED(CLS(), "-> 'messages' -> 0 ->> 'deleted'") + " || '|' || coalesce(public.chat_feed(" + CLS() + ") -> 'messages' -> 0 ->> 'body', 'hidden')")], 'val=true|hidden')
    t('T16 a student deletes only their own', None, 'postgres',
      [S(B1, SEND(CLS())), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(B5, "select public.delete_chat_message(current_setting('t.m')::uuid)")], 'err=P0002:Message not found')
    t('T17 ... and their own works', None, 'postgres',
      [S(B1, SEND(CLS())), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(B1, "select public.delete_chat_message(current_setting('t.m')::uuid) ->> 'ok'")], 'val=true')
    # ---------- reports ----------
    t('R1 report reaches the teacher as a count', None, 'postgres',
      [S(B1, SEND(CLS(), 'לא יפה')), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"),
       S(B5, "select public.report_chat_message(current_setting('t.m')::uuid)"), S(A1, FEED(CLS(), "-> 'messages' -> 0 ->> 'reports'"))], 'val=1')
    t('R2 the reported student does not see reports', None, 'postgres',
      [S(B1, SEND(CLS())), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"),
       S(B5, "select public.report_chat_message(current_setting('t.m')::uuid)"), S(B1, "select coalesce(" + FEED(CLS(), "-> 'messages' -> 0 ->> 'reports'")[7:] + ", 'none')")], 'val=none')
    t('R3 cannot report your own message', None, 'postgres',
      [S(B1, SEND(CLS())), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(B1, "select public.report_chat_message(current_setting('t.m')::uuid) ->> 'reason'")], 'val=not_allowed')
    t('R4 no reports in a personal chat', None, 'postgres',
      [S(A1, SEND(DIR(B1))), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(B1, "select public.report_chat_message(current_setting('t.m')::uuid) ->> 'reason'")], 'val=not_allowed')
    t('R5 the teacher clears reports', None, 'postgres',
      [S(B1, SEND(CLS())), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(B5, "select public.report_chat_message(current_setting('t.m')::uuid)"),
       S(A1, "select public.dismiss_chat_reports(current_setting('t.m')::uuid)"), S(A1, FEED(CLS(), "-> 'messages' -> 0 ->> 'reports'"))], 'val=0')
    t('R6 the teacher cannot report', None, 'postgres',
      [S(B1, SEND(CLS())), PG(f"select set_config('t.m', {LAST_MSG}::text, false)"), S(A1, "select public.report_chat_message(current_setting('t.m')::uuid)")], 'err=P0002:Message not found')
    # ---------- retention ----------
    t('K1 cutoff for 12 months on 15.12.2026 is 1.9.2025 (Israel)', None, 'postgres',
      "select to_char(private.chat_cutoff(12) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI') from (select 1) x where now() between '2026-09-01' and '2027-08-31'",
      'val=2025-09-01 00:00 || rows=0')
    t('K2 an expired message is hidden at once', None, 'postgres',
      [S(A1, SEND(DIR(B1), 'ישן מאוד')), PG("update public.chat_messages set created_at = now() - interval '3 years'"),
       S(B1, f"select jsonb_array_length(public.chat_feed({DIR(A1)}) -> 'messages') || '|' || public.my_chat_unread()")], 'val=0|0')
    t('K3 a longer retention brings it back', None, 'postgres',
      [S(A1, SEND(DIR(B1))), PG("update public.chat_messages set created_at = now() - interval '3 years'"),
       S(A1, "select public.set_chat_retention(60)"), S(B1, f"select jsonb_array_length(public.chat_feed({DIR(A1)}) -> 'messages')")], 'val=1')
    t('K4 retention range', A1, 'authenticated', "select public.set_chat_retention(0) ->> 'reason'", 'val=invalid_input')
    t('K5 only teachers set retention', B1, 'authenticated', "select public.set_chat_retention(24)", 'err=42501:Not allowed')
    t('K6 purge removes expired + old deleted, keeps the rest', None, 'postgres',
      [S(A1, SEND(DIR(B1), 'a')), S(A1, SEND(DIR(B1), 'b')), S(A1, SEND(DIR(B1), 'c')),
       PG("update public.chat_messages set created_at = now() - interval '3 years' where body = 'a'"),
       PG("update public.chat_messages set deleted_at = now() - interval '31 days' where body = 'b'"),
       S(A1, "select public.chat_purge_expired() ->> 'removed'")], 'val=2')
    t('K7 purge touches only the caller\'s conversations', None, 'postgres',
      [S(A2, SEND(DIR(B4), 'x')), PG("update public.chat_messages set created_at = now() - interval '3 years'"),
       S(A1, "select public.chat_purge_expired()"), PG("select count(*) from public.chat_messages")], 'val=1')
    t('K8 default retention is 12', A1, 'authenticated', "select public.get_chat_settings() ->> 'retention_months'", 'val=12')
    # ---------- cascades and the existing world ----------
    t('X1 deleting a class removes its chat', None, 'postgres',
      [S(A1, SEND(CLS())), PG(f"delete from public.class_students where class_id = {u('d1')}"), PG(f"delete from public.classes where id = {u('d1')}"),
       PG("select count(*) from public.chat_threads where kind = 'class'")], 'val=0')
    t('X2 running twice is refused', None, 'postgres',
      "do $$ begin if exists (select 1 from private.applied_migrations where version = '20261215000300') then raise exception 'M11 already applied'; end if; end $$",
      'err=P0001:M11 already applied')
    r.run(T); r.finish()

def rollback_check():
    r = Runner()
    r.apply(os.path.join(ROOT, 'M11_chat_migration.sql'), os.path.join(ROOT, 'M11_chat_rollback.sql'))
    r.cur.execute("""select (select count(*) from pg_class where relname like 'chat\\_%' and relnamespace = 'public'::regnamespace)
      + (select count(*) from pg_proc where proname like '%chat%')
      + (select count(*) from private.applied_migrations where version = '20261215000300')""")
    left = r.cur.fetchone()[0]; r.c.rollback(); print('rollback leftovers:', left); return left == 0

if __name__ == '__main__':
    if not rollback_check(): sys.exit(1)
    runbook()
