import { DEMO_USER_ID } from './demoMode';
import { makeDb } from './demoData';

// An in-memory PostgREST/GoTrue look-alike. Changes live only until the page is reloaded.
const db = makeDb();
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
const J = (body, status = 200, extra = {}) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } });
const uid = (p) => `${p}${Math.random().toString(36).slice(2, 8)}`;

function matchRow(row, k, v) {
  if (k.includes('.')) return true; // embedded-resource filters are not needed for demo data
  if (!(k in row)) return true;
  const [op, ...rest] = v.split('.'); const arg = rest.join('.'); const cur = row[k]; const s = String(cur);
  switch (op) {
    case 'eq': return s === arg;
    case 'neq': return s !== arg;
    case 'in': return arg.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')).includes(s);
    case 'is': return arg === 'null' ? cur == null : String(cur) === arg;
    case 'gt': return cur > arg; case 'gte': return cur >= arg; case 'lt': return cur < arg; case 'lte': return cur <= arg;
    default: return true;
  }
}
function applyQuery(rows, params) {
  let out = rows.filter((r) => [...params.entries()].every(([k, v]) => RESERVED.has(k) || matchRow(r, k, v)));
  const order = params.get('order');
  if (order) {
    const [col, dir] = order.split(',')[0].split('.');
    out = [...out].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
  }
  const lim = params.get('limit'); if (lim) out = out.slice(0, Number(lim));
  return out;
}

const courseTitle = (id) => db.courses.find((c) => c.id === id)?.title;
const membersOf = (classId) => db.class_students.filter((m) => m.class_id === classId).map((m) => ({ student_id: m.student_id }));
const asgRow = (a) => ({ ...a, course: { id: a.course_id, title: courseTitle(a.course_id), programming_language: 'java', course_languages: [] },
  assignment_students: [{ count: a.n }], assignment_questions: [{ count: 6 }] });

const tables = {
  profiles: () => [{ id: DEMO_USER_ID, role: 'teacher', full_name: 'דנה כהן (הדגמה)' }, ...db.students],
  teacher_students: () => db.students.map((s) => ({ status: 'active', created_at: NOW(), student: s })),
  courses: () => db.courses.map((c) => ({ ...c, course_languages: [], topics: [{ count: db.topics.filter((t) => t.course_id === c.id && t.parent_id).length }] })),
  topics: () => db.topics,
  classes: () => db.classes.map((c) => ({ ...c, course: { id: c.course_id, title: courseTitle(c.course_id) }, members: membersOf(c.id) })),
  class_students: () => db.class_students,
  course_enrollments: () => db.course_enrollments.map((e) => ({ ...e, student: db.students.find((s) => s.id === e.student_id), course: { ...db.courses.find((c) => c.id === e.course_id) } })),
  assignments: () => db.assignments.map(asgRow),
  assignment_students: () => db.assignment_students.map((r) => ({ ...r, assignment: db.assignments.find((a) => a.id === r.assignment_id) })),
  topic_study_status: () => db.topic_study_status,
  lessons: () => db.lessons.map((l) => ({ ...l, course: { id: l.course_id, title: courseTitle(l.course_id) }, topics: l.topicIds.map((topic_id) => ({ topic_id })),
    versions: db.lesson_versions.filter((v) => v.lesson_id === l.id).map((v) => ({ id: v.id, version_no: v.version_no })) })),
  lesson_versions: () => db.lesson_versions,
  lesson_early_access: () => db.lesson_early_access,
  lesson_bundles: () => [{ version_id: null, html: db.lessonHtml }],
  teacher_review_queue: () => [],
};
const NOW = () => new Date().toISOString();

function rpc(name, a) {
  switch (name) {
    case 'create_class': { const id = uid('k'); db.classes.push({ id, title: a.p_title, course_id: a.p_course_id, owner_id: 'me', created_at: NOW(), join_requires_approval: false }); return id; }
    case 'delete_class': db.classes = db.classes.filter((c) => c.id !== a.p_class_id); db.class_students = db.class_students.filter((m) => m.class_id !== a.p_class_id); return null;
    case 'set_class_member': {
      db.class_students = db.class_students.filter((m) => m.student_id !== a.p_student_id || m.class_id !== a.p_class_id);
      if (a.p_member) { const c = db.classes.find((x) => x.id === a.p_class_id); db.class_students.push({ class_id: a.p_class_id, course_id: c?.course_id, student_id: a.p_student_id }); }
      return null;
    }
    case 'set_topic_status': {
      const c = db.classes.find((x) => x.id === a.p_class_id); const r = db.topic_study_status.find((x) => x.class_id === a.p_class_id && x.topic_id === a.p_topic_id);
      if (r) r.status = a.p_status; else db.topic_study_status.push({ class_id: a.p_class_id, course_id: c?.course_id, topic_id: a.p_topic_id, status: a.p_status });
      return null;
    }
    case 'publish_lesson_version': { const v = db.lesson_versions.find((x) => x.id === a.p_version_id); const l = db.lessons.find((x) => x.id === v?.lesson_id);
      if (!l) return { ok: false, reason: 'not_found' }; if (!l.topicIds.length) return { ok: false, reason: 'no_topics' };
      l.published_version_id = v.id; return { ok: true }; }
    case 'unpublish_lesson': { const l = db.lessons.find((x) => x.id === a.p_lesson_id); if (l) l.published_version_id = null; return { ok: true }; }
    case 'archive_lesson': { const l = db.lessons.find((x) => x.id === a.p_lesson_id); if (l) l.is_archived = !!a.p_archived; return { ok: true }; }
    case 'set_lesson_topics': { const l = db.lessons.find((x) => x.id === a.p_lesson_id); if (l) l.topicIds = a.p_topic_ids; return { ok: true }; }
    case 'ta_groups': return { ok: true, groups: db.taGroups };
    case 'ta_pending': return { ok: true, classes: [], unlinked_groups: 1 };
    case 'ta_preview': return { ok: true, group: 'י', items: [], linked: 12, without_id: 0 };
    case 'list_join_requests': case 'list_class_posts': case 'roster_list': return [];
    case 'identity_backup_status': return { ok: false, reason: 'not_available' };
    default: return { ok: true };
  }
}

export async function demoFetch(input, init = {}) {
  const req = input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input));
  const method = (init.method ?? req?.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers ?? req?.headers ?? {});
  const wantObject = (headers.get('accept') ?? '').includes('object+json');
  const raw = init.body ?? null;
  let body = null; try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }

  if (url.pathname.startsWith('/auth/v1/user')) return J({ id: DEMO_USER_ID, aud: 'authenticated', role: 'authenticated', email: 'demo@example.invalid' });
  if (url.pathname.startsWith('/auth/')) return J({});
  if (url.pathname.startsWith('/rest/v1/rpc/')) return J(rpc(url.pathname.split('/').pop(), body ?? {}));
  const table = url.pathname.replace('/rest/v1/', '');
  if (method !== 'GET' && method !== 'HEAD') return J([], method === 'POST' ? 201 : 200); // plain table writes: acknowledged, not stored
  let rows = applyQuery((tables[table] ?? (() => []))(), url.searchParams);
  if (table === 'lesson_bundles') rows = [{ html: db.lessonHtml }];
  const extra = (headers.get('prefer') ?? '').includes('count=exact') ? { 'content-range': `0-${Math.max(0, rows.length - 1)}/${rows.length}` } : {};
  if (wantObject) return rows.length ? J(rows[0], 200, extra) : J({ code: 'PGRST116', message: 'no rows', details: '', hint: '' }, 406);
  return J(rows, 200, extra);
}
