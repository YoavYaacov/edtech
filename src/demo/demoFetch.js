import { DEMO_STUDENT_ID, DEMO_USER_ID, demoPersona, demoUserId } from './demoMode';
import { makeDb } from './demoData';
import { DEMO_AQ_IMAGES, DEMO_AQ_SOLUTION_IMAGES, DEMO_IMAGE_FILES } from './demoImages';
import { DEMO_PARTS, DEMO_QUESTIONS } from './demoQuestions';
import { makeChatDemo } from './demoChat';
import { addDemoCsCourse, importRpc, importTables } from './demoImport';
import { addAiSignalsDemo } from './demoAiSignals';
import { makeLiveDemo } from './demoLive';

// An in-memory PostgREST/GoTrue look-alike. Changes live only until the page is reloaded.
const db = makeDb();
// question images (M7): bank rows, published copies and the "files" (object URLs of what was picked in this tab)
db.links = { k1: [
  { id: 'ln1', title: 'אתר הספר', url: 'https://www.example.com/book' },
  { id: 'ln2', title: 'דף נוסחאות', url: 'https://www.example.com/formulas.pdf' },
  { id: 'ln3', title: 'התיקייה המשותפת של הכיתה', url: 'https://drive.example.com/class-11-1' },
  { id: 'ln5', title: 'סרטון: מבוא לסדרות חשבוניות', url: 'https://youtu.be/_cooC3yG_p0' },
], kp48: [{ id: 'ln4', title: 'סרטון: סדרות חשבוניות', url: 'https://www.youtube.com/watch?v=_cooC3yG_p0&t=60s' }] };
db.classFiles = { k1: [
  { id: 'cf1', title: 'דף נוסחאות לבגרות', path: 'k1/demo/f1.pdf', mime_type: 'application/pdf', size_bytes: 248000, created_at: '2026-12-11T09:00:00Z' },
  { id: 'cf2', title: 'שרטוט פרבולה מהשיעור', path: 'k1/demo/f2.png', mime_type: 'image/png', size_bytes: 61000, created_at: '2026-12-13T12:00:00Z' },
], kp48: [{ id: 'cf3', title: 'דף נוסחאות — סדרות', path: 'k1/demo/f1.pdf', mime_type: 'application/pdf', size_bytes: 248000, created_at: '2026-12-14T10:00:00Z' }] };
db.questions = [...DEMO_QUESTIONS]; db.qparts = DEMO_PARTS.map((x) => ({ ...x })); db.qimages = []; db.aqImages = [...DEMO_AQ_IMAGES]; db.qsolImages = []; db.aqSolImages = [...DEMO_AQ_SOLUTION_IMAGES]; const files = new Map(Object.entries(DEMO_IMAGE_FILES)); const fileMeta = new Map();
addDemoCsCourse(db);
addAiSignalsDemo(db, new Date(Date.now() - 864e5).toISOString()); // M18 review-screen demo (a7)
export const demoImageUrl = (path) => files.get(path) ?? null;
// class files (C2): two made-up files on class k1; their contents are made only when one is opened
const DEMO_PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
  + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 420 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n'
  + '4 0 obj<</Length 60>>stream\nBT /F1 22 Tf 40 100 Td (Demo file: formula sheet) Tj ET\nendstream endobj\n'
  + '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';
const DEMO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260" viewBox="-10 -10 20 13"><path d="M-8 2h16M0 2v-11" stroke="#888" stroke-width=".08"/>'
  + '<path d="M-3 -7 Q0 11 3 -7" fill="none" stroke="#4f46e5" stroke-width=".15"/></svg>';
const DEMO_FILE_BODIES = { 'k1/demo/f1.pdf': [DEMO_PDF, 'application/pdf'], 'k1/demo/f2.png': [DEMO_SVG, 'image/svg+xml'] };
export function demoFileUrl(path) {
  if (!files.has(path) && DEMO_FILE_BODIES[path] && typeof URL.createObjectURL === 'function') {
    const [body, type] = DEMO_FILE_BODIES[path]; files.set(path, URL.createObjectURL(new Blob([body], { type })));
  }
  return files.get(path) ?? null;
}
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
// the CS course teaches Java and C# in the assignment list, so the list shows each assignment's language chip
const asgRow = (a) => ({ ...a, course: { id: a.course_id, title: courseTitle(a.course_id), programming_language: 'java', course_languages: a.course_id === 'c2' ? [{ programming_language: 'java' }, { programming_language: 'csharp' }] : [] },
  assignment_students: [{ count: a.n }], assignment_questions: [{ count: 6 }] });

function addAssignment(fields) {
  const row = { status: 'draft', due_at: null, published_at: null, closed_at: null, instructions_md: '', programming_language: 'java', n: 0,
    ...fields, id: uid('a'), created_at: NOW() };
  db.assignments.push(row);
  return row;
}

// the demo class k1 starts with an active join link, so the panel shows its full layout
const joinLinks = () => (db.joinLinks ??= [{ id: 'jl1', class_id: 'k1', token: 'demo-k1-join', expires_at: new Date(Date.now() + 14 * 864e5).toISOString(), max_uses: null, uses: 3, revoked_at: null }]);
const tables = {
  profiles: () => [{ id: DEMO_USER_ID, role: 'teacher', full_name: 'דנה כהן (הדגמה)' }, ...db.students],
  teacher_students: () => db.students.map((s) => ({ status: 'active', created_at: NOW(), student: s })),
  courses: () => db.courses.map((c) => ({ ...c, course_languages: [], topics: [{ count: db.topics.filter((t) => t.course_id === c.id && t.parent_id).length }] })),
  topics: () => db.topics,
  // as in the real data: the maths course has no programming language, the CS course has Java
  classes: () => db.classes.map((c) => ({ ...c, course: { id: c.course_id, title: courseTitle(c.course_id), programming_language: c.course_id === 'c2' ? 'java' : null }, members: membersOf(c.id) })),
  class_students: () => db.class_students,
  class_join_links: () => joinLinks(),
  course_enrollments: () => db.course_enrollments.map((e) => ({ ...e, student: db.students.find((s) => s.id === e.student_id), course: { ...db.courses.find((c) => c.id === e.course_id) } })),
  assignments: () => db.assignments.map(asgRow),
  assignment_classes: () => db.assignment_classes.map((r) => ({ ...r, assignment: db.assignments.find((a) => a.id === r.assignment_id) ?? null })),
  assignment_students: () => db.assignment_students.map((r) => ({ ...r, submitted_at: db.teacherSubmitted.has(`${r.assignment_id}:${r.student_id}`) ? NOW() : null,
    reopened_at: db.reopenedAt?.[`${r.assignment_id}:${r.student_id}`] ?? null, submitted_by: db.submittedBy?.[`${r.assignment_id}:${r.student_id}`] ?? null, assignment: db.assignments.find((a) => a.id === r.assignment_id), student: db.students.find((s) => s.id === r.student_id) ?? null })),
  // teacher: self-reports follow the assignment's tracking level (minimal → nothing, as row-level security will do)
  assignment_progress: () => db.progress.filter((x) => asgOf(x.aq)?.tracking_level !== 'minimal').map((x) => ({ assignment_question_id: x.aq, student_id: x.student_id, state: x.state })),
  // question_id (demo only): each made-up assignment question stands for one made-up bank question, so a live lesson can show it
  assignment_questions: () => db.assignment_questions.map((q, i) => ({ question_id: q.parent_id ? null : `dq${(i % 12) + 1}`, ...q, question: { id: q.question_id ?? q.id, title: q.title, body_md: q.body_md, status: q.bank_status ?? 'ready', updated_at: NOW(), question_type: q.question_type, question_hints: [{ count: 2 }],
    question_parts: db.assignment_questions.filter((p) => p.parent_id === q.id).map((p) => ({ label: p.part_label ?? '', body_md: p.body_md, position: p.position })) } })),
  topic_study_status: () => db.topic_study_status,
  lessons: () => db.lessons.map((l) => ({ ...l, course: { id: l.course_id, title: courseTitle(l.course_id) }, topics: l.topicIds.map((topic_id) => ({ topic_id })),
    versions: db.lesson_versions.filter((v) => v.lesson_id === l.id).map((v) => ({ id: v.id, version_no: v.version_no })) })),
  lesson_versions: () => db.lesson_versions,
  lesson_early_access: () => db.lesson_early_access,
  lesson_bundles: () => [{ version_id: null, html: db.lessonHtml }],
  teacher_review_queue: () => [],
  // review screen (feedback box demo): the made-up student's answers and attempts, with the feedback row id the screen keys on
  answers: () => [...db.answers, ...(db.peerAnswers ?? [])].map(({ id, assignment_question_id, student_id, status, content, draft_saved_at }) => ({ id, assignment_question_id, student_id, status, content: content ?? null, draft_saved_at: draft_saved_at ?? null })),
  answer_submissions: () => [...db.answer_submissions, ...(db.peerSubmissions ?? [])].map((x) => ({ ...x, feedback: x.feedback ? { id: `fb-${x.id}`, returned_at: null, ...x.feedback } : null })),
  // teacher's progress grid: other students' hints / final answer / solution views (made up, a7)
  question_reveals: () => db.peerReveals ?? [],
  answer_activity: () => db.activity ?? [],
  answer_snapshots: () => db.snapshots ?? [],
  questions: () => db.questions.map((q) => ({ ...q, question_parts: [{ count: db.qparts.filter((x) => x.question_id === q.id).length }] })),
  question_images: () => db.qimages,
  question_parts: () => db.qparts,
  assignment_question_images: () => db.aqImages,
  question_solution_images: () => db.qsolImages,
  assignment_question_solution_images: () => db.aqSolImages,
  ...importTables(db),
};
const NOW = () => new Date().toISOString();

// ---- the made-up student's view (what row-level security would return for her): only HER class, courses, answers
const isStudent = () => demoPersona() === 'student';
// M31: the demo student has completed one lesson and opened another, so the library shows all three marks
db.lessonViews = [
  { lesson_id: 'l2', student_id: DEMO_STUDENT_ID, first_opened_at: NOW(), last_opened_at: NOW(), completed_at: NOW() },
  { lesson_id: 'l7', student_id: DEMO_STUDENT_ID, first_opened_at: NOW(), last_opened_at: NOW(), completed_at: null },
];
const ME = DEMO_STUDENT_ID;
const TEACHER = { id: DEMO_USER_ID, full_name: 'דנה כהן (הדגמה)' };
const myClassIds = () => db.class_students.filter((m) => m.student_id === ME).map((m) => m.class_id);
const myCourseIds = () => db.course_enrollments.filter((e) => e.student_id === ME).map((e) => e.course_id);
const myAssignmentIds = () => db.assignment_students.filter((r) => r.student_id === ME).map((r) => r.assignment_id);
const myAssignments = () => db.assignments.filter((a) => myAssignmentIds().includes(a.id) && a.status !== 'draft');
const myAqIds = () => db.assignment_questions.filter((q) => myAssignments().some((a) => a.id === q.assignment_id)).map((q) => q.id);
const revealed = (aq, kind) => db.reveals.filter((r) => r.aq === aq && r.kind === kind).length;
// ---- demo-only mirror of the server rules for the new model (the real ones live in M6ב/M13 and are tested there) ----
const aqOf = (id) => db.assignment_questions.find((q) => q.id === id);
const asgOf = (aqId) => db.assignments.find((a) => a.id === aqOf(aqId)?.assignment_id);
const progOf = (aqId) => db.progress.find((x) => x.aq === aqId && x.student_id === ME)?.state ?? null;
function gate(aqId, kind) {
  const a = asgOf(aqId); if (!a?.kind) return 'legacy';
  const v = kind === 'answer' ? a.answer_visibility : a.solution_visibility;
  if (v === 'never') return 'locked'; if (v === 'open') return 'ok';
  if (v === 'after_solved') return progOf(aqId) === 'solved' ? 'ok' : 'report_solved_first';
  if (v === 'after_submission') return db.submittedAt[a.id] ? 'ok' : 'submit_assignment_first';
  const r = db.answers.find((x) => x.assignment_question_id === aqId); return r?.status === 'submitted' ? 'ok' : 'submit_first';
}
const canRead = (aqId, kind) => revealed(aqId, kind) > 0 && (gate(aqId, kind) === 'ok' || gate(aqId, kind) === 'legacy');
// demo-only mirror of the real rule (a lesson opens for a class when a linked topic — or its main topic — is learning/learned, or via early access)
function topicOpenFor(classId, topicId, topics) {
  const t = topics.find((x) => x.id === topicId); if (!t) return false;
  const anchors = !t.parent_id ? topics.filter((x) => x.parent_id === t.id).map((x) => x.id) : [t.id];
  return db.topic_study_status.some((r) => r.class_id === classId && anchors.includes(r.topic_id) && ['learning', 'learned'].includes(r.status));
}
function visibleLessons() {
  return db.lessons.filter((l) => l.published_version_id && !l.is_archived).filter((l) => {
    const classes = db.classes.filter((c) => myClassIds().includes(c.id) && c.course_id === l.course_id);
    if (!classes.length) return false;
    const topics = db.topics.filter((t) => t.course_id === l.course_id);
    return classes.some((c) => db.lesson_early_access.some((e) => e.lesson_id === l.id && e.class_id === c.id) || l.topicIds.some((tid) => topicOpenFor(c.id, tid, topics)));
  });
}
const studentTables = {
  profiles: () => [{ ...db.students.find((x) => x.id === ME), role: 'student' }, { ...TEACHER, role: 'teacher' }],
  teacher_students: () => [{ status: 'active', teacher: TEACHER }],
  course_enrollments: () => db.course_enrollments.filter((e) => e.student_id === ME).map((e) => ({ ...e, course: { id: e.course_id, title: courseTitle(e.course_id), code: null } })),
  courses: () => db.courses.filter((c) => myCourseIds().includes(c.id)),
  topics: () => db.topics.filter((t) => myCourseIds().includes(t.course_id) && !t.is_archived),
  topic_study_status: () => db.topic_study_status.filter((r) => myClassIds().includes(r.class_id)),
  class_students: () => db.class_students.filter((m) => m.student_id === ME),
  classes: () => db.classes.filter((c) => myClassIds().includes(c.id)).map((c) => ({ ...c, course: { id: c.course_id, title: courseTitle(c.course_id) } })),
  assignments: () => myAssignments().map((a) => ({ ...a, course: { id: a.course_id, title: courseTitle(a.course_id) },
    assignment_questions: db.assignment_questions.filter((q) => q.assignment_id === a.id).map((q) => ({ id: q.id, parent_id: q.parent_id ?? null })) })),
  assignment_questions: () => db.assignment_questions.filter((q) => myAqIds().includes(q.id)),
  answers: () => db.answers.filter((a) => a.student_id === ME),
  answer_submissions: () => db.answer_submissions,
  assignment_question_hints: () => db.hints.filter((h) => h.level <= revealed(h.assignment_question_id, 'hint')),
  assignment_question_solutions: () => db.solutions.filter((x) => canRead(x.assignment_question_id, 'solution')),
  assignment_question_answers: () => db.finals.filter((x) => canRead(x.assignment_question_id, 'answer')),
  assignment_progress: () => db.progress.filter((x) => x.student_id === ME).map((x) => ({ assignment_question_id: x.aq, state: x.state })),
  assignment_students: () => db.assignment_students.filter((r) => r.student_id === ME).map((r) => ({ ...r, submitted_at: db.submittedAt[r.assignment_id] ?? null })),
  lesson_views: () => db.lessonViews.filter((v) => v.student_id === ME),
  lessons: () => visibleLessons().map((l) => ({ id: l.id, title: l.title, lesson_number: l.lesson_number, created_at: l.created_at, published_version_id: l.published_version_id, course: { id: l.course_id, title: courseTitle(l.course_id) },
    topics: l.topicIds.map((topic_id) => ({ topic_id })) })),
  question_images: () => [],
  question_reveals: () => [], // other students' views are the teacher's only
  assignment_question_images: () => db.aqImages.filter((x) => myAqIds().includes(x.assignment_question_id)),
  question_solution_images: () => [],
  // M19: only together with the solution itself
  assignment_question_solution_images: () => db.aqSolImages.filter((x) => myAqIds().includes(x.assignment_question_id) && canRead(x.assignment_question_id, 'solution')),
};

// chat (M11): its own small module
const chatDemo = makeChatDemo({ db, isStudent, me: ME, teacherId: DEMO_USER_ID, teacherName: TEACHER.full_name, courseTitle });

const liveDemo = makeLiveDemo({ isStudent, db, studentId: () => DEMO_STUDENT_ID });

function rpc(name, a) {
  const imp = importRpc(db, name, a); if (imp !== undefined) return imp;
  const fromLive = liveDemo(name, a); if (fromLive !== undefined) return fromLive;
  const fromChat = chatDemo(name, a);
  if (fromChat !== undefined) return fromChat;
  switch (name) {
    case 'create_class': { const id = uid('k'); db.classes.push({ id, title: a.p_title, course_id: a.p_course_id, kind: 'class', personal_student_id: null, owner_id: 'me', created_at: NOW(), join_requires_approval: false }); return id; }
    // M12 (demo mirror; the real rules are in the migration and its tests): find or make a private student's personal page
    case 'ensure_personal_class': {
      const { p_course_id: course, p_student_id: sid } = a;
      if (!db.course_enrollments.some((e) => e.course_id === course && e.student_id === sid)) return { ok: false, reason: 'not_enrolled' };
      const regular = db.classes.find((c) => c.kind !== 'personal' && c.course_id === course && db.class_students.some((m) => m.class_id === c.id && m.student_id === sid));
      if (regular) return { ok: false, reason: 'in_class', class_id: regular.id };
      const have = db.classes.find((c) => c.kind === 'personal' && c.course_id === course && c.personal_student_id === sid);
      if (have) return { ok: true, class_id: have.id };
      const id = uid('kp');
      db.classes.push({ id, title: db.students.find((x) => x.id === sid)?.full_name ?? 'תלמיד פרטי', course_id: course, kind: 'personal', personal_student_id: sid, owner_id: 'me', created_at: NOW(), join_requires_approval: true });
      db.class_students.push({ class_id: id, course_id: course, student_id: sid });
      return { ok: true, class_id: id };
    }
    // M16 demo mirror: link a class and make its members recipients (the real rules, language included, are in the migration)
    case 'assign_recipients': {
      const asg = db.assignments.find((x) => x.id === a.p_assignment_id);
      if (!asg) return { ok: false, reason: 'not_found' };
      for (const cid of a.p_class_ids ?? []) {
        if (!db.assignment_classes.some((r) => r.assignment_id === asg.id && r.class_id === cid)) db.assignment_classes.push({ assignment_id: asg.id, class_id: cid, created_at: NOW() });
        for (const m of db.class_students.filter((x) => x.class_id === cid)) {
          if (!db.assignment_students.some((r) => r.assignment_id === asg.id && r.student_id === m.student_id)) db.assignment_students.push({ assignment_id: asg.id, student_id: m.student_id });
        }
      }
      for (const sid of a.p_private_ids ?? []) {
        if (!db.assignment_students.some((r) => r.assignment_id === asg.id && r.student_id === sid)) db.assignment_students.push({ assignment_id: asg.id, student_id: sid });
      }
      return { ok: true };
    }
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
    // demo upload: the lesson lives in memory only (never sent anywhere), so a file can be tried in the real viewer
    case 'import_lesson_version': {
      let l = db.lessons.find((x) => x.lesson_key === a.p_lesson_key);
      if (!l) { l = { id: `lu${db.lessons.length + 1}`, title: a.p_title, lesson_key: a.p_lesson_key, lesson_number: null, course_id: a.p_course_id, published_version_id: null, is_archived: false, updated_at: NOW(), created_at: NOW(), topicIds: a.p_topic_ids ?? [] }; db.lessons.push(l); }
      if (/^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$/.test(String(a.p_meta?.lessonNumber ?? ''))) l.lesson_number = String(a.p_meta.lessonNumber);
      const no = db.lesson_versions.filter((v) => v.lesson_id === l.id).length + 1;
      const id = `${l.id}v${no}`;
      db.lesson_versions.push({ id, lesson_id: l.id, version_no: no, title: a.p_title, size_bytes: (a.p_html ?? '').length, origin: 'upload', restored_from: null, created_at: NOW(), published_at: null });
      db.lessonHtmlByVersion = { ...(db.lessonHtmlByVersion ?? {}), [id]: a.p_html };
      return { ok: true, lesson_id: l.id, version_id: id, version_no: no, duplicate: false };
    }
    case 'unpublish_lesson': { const l = db.lessons.find((x) => x.id === a.p_lesson_id); if (l) l.published_version_id = null; return { ok: true }; }
    case 'archive_lesson': { const l = db.lessons.find((x) => x.id === a.p_lesson_id); if (l) l.is_archived = !!a.p_archived; return { ok: true }; }
    case 'set_lesson_number': {   // M27 demo mirror (the real rules are in the migration and its tests)
      const l = db.lessons.find((x) => x.id === a.p_lesson_id); const v = String(a.p_number ?? '').trim();
      if (v && !/^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$/.test(v)) return { ok: false, reason: 'bad_number' };
      const n = v ? v.split('.').map((p) => String(Number(p))).join('.') : null;
      if (l) l.lesson_number = n; return { ok: true, lesson_number: n };
    }
    case 'set_lesson_topics': { const l = db.lessons.find((x) => x.id === a.p_lesson_id); if (l) l.topicIds = a.p_topic_ids; return { ok: true }; }
    case 'ta_groups': return { ok: true, groups: db.taGroups };
    case 'ta_pending': return { ok: true, classes: [], unlinked_groups: 1 };
    case 'ta_preview': return { ok: true, group: 'י', items: [], linked: 12, without_id: 0 };
    case 'set_class_layout': {
      const c = db.classes.find((x) => x.id === a.p_class_id);
      if (!c) return { ok: false, reason: 'not_found' };
      c.layout = a.p_layout?.length ? [...a.p_layout] : null;
      return { ok: true, layout: c.layout };
    }
    case 'my_classes': return db.classes.filter((c) => myClassIds().includes(c.id)).map((c) => ({ class_id: c.id, class_title: c.title, kind: c.kind ?? 'class', course_id: c.course_id, course_title: courseTitle(c.course_id) }));
    case 'list_class_posts': return a.p_class_id === 'k1' ? db.posts : (db.personalPosts[a.p_class_id] ?? []);
    // C3: one post to several classes. Demo: po1 is shared with יב׳ 2; a new multi-class post shows on k1's board.
    case 'create_class_post_multi': {
      if (!Array.isArray(a.p_class_ids) || a.p_class_ids.length < 2) return { ok: false, reason: 'bad_classes' };
      const group = uid('gr');
      if (a.p_class_ids.includes('k1')) {
        const lesson = a.p_lesson_id ? db.lessons.find((l) => l.id === a.p_lesson_id) : null;
        const asg = a.p_assignment_id ? db.assignments.find((x) => x.id === a.p_assignment_id) : null;
        db.posts.unshift({ id: uid('po'), group_id: group, group_classes: a.p_class_ids, body: String(a.p_body).trim(), pinned: Boolean(a.p_pinned),
          comments_mode: a.p_comments_mode, comment_count: 0, created_at: NOW(), edited_at: null, author_name: 'דנה כהן',
          lesson: lesson ? { id: lesson.id, title: lesson.title } : null, assignment: asg ? { id: asg.id, title: asg.title } : null });
      }
      return { ok: true, group_id: group, count: a.p_class_ids.length };
    }
    case 'create_class_post': {
      if (a.p_class_id !== 'k1' && db.classes.find((c) => c.id === a.p_class_id)?.kind === 'personal') {
        const id = uid('pp');
        (db.personalPosts[a.p_class_id] ??= []).unshift({ id, body: String(a.p_body).trim(), pinned: Boolean(a.p_pinned), comments_mode: a.p_comments_mode, comment_count: 0,
          created_at: NOW(), edited_at: null, author_name: 'דנה כהן', lesson: null, assignment: null });
        return { ok: true, id };
      }
      if (a.p_class_id !== 'k1') return { ok: true, id: uid('po') };
      const lesson = a.p_lesson_id ? db.lessons.find((l) => l.id === a.p_lesson_id) : null;
      const asg = a.p_assignment_id ? db.assignments.find((x) => x.id === a.p_assignment_id) : null;
      const id = uid('po');
      db.posts.unshift({ id, body: String(a.p_body).trim(), pinned: Boolean(a.p_pinned), comments_mode: a.p_comments_mode, comment_count: 0,
        created_at: NOW(), edited_at: null, author_name: 'דנה כהן',
        lesson: lesson ? { id: lesson.id, title: lesson.title } : null, assignment: asg ? { id: asg.id, title: asg.title } : null });
      return { ok: true, id };
    }
    // C5: the teacher's "notify students"; the student's unread board notifications (marked read through the table)
    case 'notify_class_post': return { ok: true, sent: 30 };
    case 'my_board_notifications': return isStudent() ? db.boardNotes.filter((n) => !n.read_at && myClassIds().includes(n.class_id)) : [];
    case 'post_group_classes': {
      const p = db.posts.find((x) => x.id === a.p_post_id);
      const ids = p?.id === 'po1' ? ['k1', 'k2'] : p?.group_classes;
      if (!ids) return { group_id: null, classes: [] };
      return { group_id: p.group_id ?? 'gr-po1', classes: ids.map((id) => ({ class_id: id, title: db.classes.find((c) => c.id === id)?.title, post_id: id === 'k1' ? p.id : uid('po') })) };
    }
    case 'update_class_post_group': case 'update_class_post': {
      const p = a.p_group_id ? db.posts.find((x) => (x.group_id ?? (x.id === 'po1' ? 'gr-po1' : null)) === a.p_group_id) : db.posts.find((x) => x.id === a.p_post_id);
      if (p) {
        const body = String(a.p_body).trim();
        if (body !== p.body) p.edited_at = NOW();
        Object.assign(p, { body, pinned: Boolean(a.p_pinned), comments_mode: a.p_comments_mode });
      }
      return { ok: true, count: 1 };
    }
    case 'delete_class_post_group': db.posts = db.posts.filter((x) => (x.group_id ?? (x.id === 'po1' ? 'gr-po1' : null)) !== a.p_group_id); return { ok: true, count: 2 };
    case 'delete_class_post': db.posts = db.posts.filter((x) => x.id !== a.p_post_id); return null;
    case 'list_class_links': return (db.links[a.p_class_id] ?? []).map((l, i) => ({ ...l, position: i }));
    case 'add_class_link': {
      const list = (db.links[a.p_class_id] ??= []); if (list.length >= 30) return { ok: false, reason: 'limit' };
      if (!/^https:\/\/[^\s/?#]+\S*$/.test(a.p_url ?? '')) return { ok: false, reason: 'bad_url' };
      const id = uid('ln'); list.push({ id, title: String(a.p_title).trim(), url: a.p_url }); return { ok: true, id, position: list.length - 1 };
    }
    case 'update_class_link': { const l = Object.values(db.links).flat().find((x) => x.id === a.p_link_id); if (l) { l.title = String(a.p_title).trim(); l.url = a.p_url; } return { ok: true }; }
    case 'delete_class_link': for (const k of Object.keys(db.links)) db.links[k] = db.links[k].filter((x) => x.id !== a.p_link_id); return null;
    case 'reorder_class_links': { const list = db.links[a.p_class_id] ?? []; db.links[a.p_class_id] = a.p_ids.map((id) => list.find((x) => x.id === id)).filter(Boolean); return { ok: true }; }
    case 'list_class_files': return [...(db.classFiles[a.p_class_id] ?? [])].sort((x, y) => (x.created_at < y.created_at ? 1 : -1));
    case 'add_class_file': {
      const m = fileMeta.get(a.p_path); if (!m) return { ok: false, reason: 'not_uploaded' };
      const list = (db.classFiles[a.p_class_id] ??= []); if (list.length >= 50) return { ok: false, reason: 'limit' };
      const id = uid('cf'); list.push({ id, title: String(a.p_title).trim(), path: a.p_path, mime_type: m.type, size_bytes: m.size, created_at: NOW() }); return { ok: true, id };
    }
    case 'rename_class_file': { const f = Object.values(db.classFiles).flat().find((x) => x.id === a.p_id); if (f) f.title = String(a.p_title).trim(); return { ok: true }; }
    case 'remove_class_file': {
      let path = null;
      for (const k of Object.keys(db.classFiles)) db.classFiles[k] = db.classFiles[k].filter((x) => { if (x.id === a.p_id) { path = x.path; return false; } return true; });
      return { ok: true, path };
    }
    case 'list_post_comments': return a.p_post_id === 'po1' ? [{ id: 'cm1', body: 'תודה! מתחילה היום.', author_name: db.students[0].full_name, created_at: NOW(), mine: true }] : [];
    // M31 demo mirror: the student's opened / completed mark (the real rules are in the migration and its tests)
    case 'record_lesson_view': {
      if (!isStudent() || !visibleLessons().some((l) => l.id === a.p_lesson_id)) return { ok: false, reason: 'not_available' };
      let v = db.lessonViews.find((x) => x.lesson_id === a.p_lesson_id && x.student_id === ME);
      if (!v) { v = { lesson_id: a.p_lesson_id, student_id: ME, first_opened_at: NOW(), last_opened_at: NOW(), completed_at: null }; db.lessonViews.push(v); }
      if (a.p_completed) v.completed_at = v.completed_at ?? NOW(); else v.last_opened_at = NOW();
      return { ok: true };
    }
    case 'set_lesson_early_access': {
      db.lesson_early_access = db.lesson_early_access.filter((e) => e.lesson_id !== a.p_lesson_id || e.class_id !== a.p_class_id);
      if (a.p_enabled) db.lesson_early_access.push({ lesson_id: a.p_lesson_id, class_id: a.p_class_id });
      return { ok: true };
    }
    case 'save_answer': {
      let r = db.answers.find((x) => x.assignment_question_id === a.p_assignment_question_id && x.student_id === ME);
      if (r && r.status !== 'draft') return { ok: false, reason: 'already_submitted' };
      if (!r) { r = { id: `an-${a.p_assignment_question_id}`, assignment_question_id: a.p_assignment_question_id, student_id: ME, status: 'draft', created_at: NOW(), submitted_at: null }; db.answers.push(r); }
      r.content = a.p_content; r.draft_saved_at = NOW(); return r.draft_saved_at; // like the real RPC: a timestamp, not an object
    }
    case 'submit_answer': {
      const r = db.answers.find((x) => x.assignment_question_id === a.p_assignment_question_id && x.student_id === ME);
      const as = asgOf(a.p_assignment_question_id);   // M17: like the server, a whole-assignment submit waits for every mark
      if (as?.kind === 'submission' && as.submission_required !== false) {
        const qs = db.assignment_questions.filter((q) => q.assignment_id === as.id);
        if (qs.some((q) => !qs.some((c) => c.parent_id === q.id) && !db.progress.some((x) => x.aq === q.id && x.student_id === ME))) return { ok: false, reason: 'unmarked' };
      }
      if (!r || !String(r.content ?? '').trim()) return { ok: false, reason: 'empty' };
      if (r.status !== 'draft') return { ok: false, reason: 'already_submitted' };
      const n = db.answer_submissions.filter((x) => x.answer_id === r.id).length + 1;
      db.answer_submissions.push({ id: uid('sub'), answer_id: r.id, attempt_number: n, content: r.content, submitted_at: NOW(), feedback: null });
      r.status = 'submitted'; r.submitted_at = NOW(); return { ok: true, attempt: n };
    }
    case 'reveal_hint': {
      const id = a.p_assignment_question_id, as = asgOf(id); const k = revealed(id, 'hint');
      if (as?.kind && !as.hints_enabled) return { ok: false, reason: 'hints_disabled' };
      if (k >= 2) return { ok: false, reason: 'no_more_hints' };
      if (as?.kind && as.hints_staged === false) { for (let l = k; l < 2; l++) db.reveals.push({ aq: id, kind: 'hint' }); return { ok: true, level: 2, all: true }; }
      db.reveals.push({ aq: id, kind: 'hint' }); return { ok: true, level: k + 1 };
    }
    case 'reveal_solution': {
      const g = gate(a.p_assignment_question_id, 'solution'); if (g !== 'ok' && g !== 'legacy') return { ok: false, reason: g };
      if (!revealed(a.p_assignment_question_id, 'solution')) db.reveals.push({ aq: a.p_assignment_question_id, kind: 'solution' }); return { ok: true };
    }
    case 'reveal_answer': {
      const g = gate(a.p_assignment_question_id, 'answer'); if (g !== 'ok') return { ok: false, reason: g === 'legacy' ? 'locked' : g };
      if (!revealed(a.p_assignment_question_id, 'answer')) db.reveals.push({ aq: a.p_assignment_question_id, kind: 'answer' }); return { ok: true };
    }
    case 'report_progress': {
      const id = a.p_assignment_question_id; db.progress = db.progress.filter((x) => !(x.aq === id && x.student_id === ME));
      if (a.p_state !== 'not_tried') db.progress.push({ aq: id, student_id: ME, state: a.p_state }); return { ok: true, state: a.p_state };
    }
    case 'submit_assignment': {
      const qs = db.assignment_questions.filter((q) => q.assignment_id === a.p_assignment_id);
      // M17: every unit (question, or each part) carries the student's own mark first
      const units = qs.filter((q) => !qs.some((c) => c.parent_id === q.id));
      const unmarked = units.filter((q) => !db.progress.some((x) => x.aq === q.id && x.student_id === ME)).length;
      if (unmarked) return { ok: false, reason: 'unmarked', unmarked };
      const done = qs.filter((q) => String(db.answers.find((x) => x.assignment_question_id === q.id)?.content ?? '').trim()).length;
      if (done < qs.length && !a.p_confirm_partial) return { ok: false, reason: 'partial_needs_confirm', answered: done, total: qs.length };
      db.submittedAt[a.p_assignment_id] = NOW(); return { ok: true, submitted_at: db.submittedAt[a.p_assignment_id], answered: done, total: qs.length };
    }
    // M22 (demo mirror; the real rules are in the migration and its tests): the teacher returns a submission for correction
    case 'reopen_submission': {
      const asg = db.assignments.find((x) => x.id === a.p_assignment_id); const key = `${a.p_assignment_id}:${a.p_student_id}`;
      if (!asg) return { ok: false, reason: 'not_a_submission' };
      if (asg.kind !== 'submission') return { ok: false, reason: 'not_a_submission' };
      if (!db.teacherSubmitted.has(key)) return { ok: false, reason: 'not_submitted' };
      if (asg.status !== 'published' || asg.closed_at) return { ok: false, reason: 'closed' };
      const aqIds = db.assignment_questions.filter((q) => q.assignment_id === asg.id).map((q) => q.id);
      const mine = [...db.answers, ...(db.peerAnswers ?? [])].filter((x) => x.student_id === a.p_student_id && aqIds.includes(x.assignment_question_id));
      const subs = [...db.answer_submissions, ...(db.peerSubmissions ?? [])].filter((x) => mine.some((m) => m.id === x.answer_id));
      if (subs.some((x) => x.feedback)) return { ok: false, reason: 'review_started' };
      db.teacherSubmitted.delete(key);
      db.reopenedAt = { ...(db.reopenedAt ?? {}), [key]: NOW() }; if (db.submittedBy) delete db.submittedBy[key];
      const open = mine.filter((x) => x.status === 'submitted'); open.forEach((x) => { x.status = 'draft'; });
      return { ok: true, answers_reopened: open.length };
    }
    // M25 (demo mirror): the teacher submits a reopened submission with the answers as they are now
    case 'teacher_submit_for_student': {
      const key = `${a.p_assignment_id}:${a.p_student_id}`;
      if (db.teacherSubmitted.has(key)) return { ok: false, reason: 'already_submitted' };
      if (!db.reopenedAt?.[key]) return { ok: false, reason: 'not_reopened' };
      const aqIds = db.assignment_questions.filter((q) => q.assignment_id === a.p_assignment_id).map((q) => q.id);
      const mine = [...db.answers, ...(db.peerAnswers ?? [])].filter((x) => x.student_id === a.p_student_id && aqIds.includes(x.assignment_question_id) && x.status === 'draft' && String(x.content ?? '').trim());
      mine.forEach((x) => { x.status = 'submitted'; });
      db.teacherSubmitted.add(key); db.submittedBy = { ...(db.submittedBy ?? {}), [key]: 'teacher' };
      return { ok: true, answers_submitted: mine.length };
    }
    case 'clone_assignment_to_language': {
      const src = db.assignments.find((x) => x.id === a.p_source_id); if (!src) return { ok: false, reason: 'not_found' };
      const copy = addAssignment({ ...src, title: a.p_title || src.title, programming_language: a.p_target_language, status: 'draft', published_at: null, closed_at: null, n: 0 });
      return { ok: true, assignment_id: copy.id };
    }
    case 'save_question': return a.p?.id ?? uid('q');
    case 'save_question_parts': {
      const keep = db.qparts.filter((x) => x.question_id !== a.p_question_id);
      const before = db.qparts.filter((x) => x.question_id === a.p_question_id);
      const saved = (a.p_parts ?? []).map((pt, i) => ({ id: pt.id || uid('qp'), question_id: a.p_question_id, position: i, label: pt.label ?? '', body_md: pt.body_md ?? '',
        points: pt.points ?? null, question_part_hints: pt.hints ?? [], question_part_solutions: pt.solution ?? null,
        question_part_images: before.find((x) => x.id === pt.id)?.question_part_images ?? [],
        question_part_solution_images: before.find((x) => x.id === pt.id)?.question_part_solution_images ?? [] }));
      const gone = before.filter((x) => !saved.some((y) => y.id === x.id)).flatMap((x) => [...(x.question_part_images ?? []), ...(x.question_part_solution_images ?? [])]);
      db.qparts = [...keep, ...saved];
      return { ok: true, ids: saved.map((x) => x.id), removed_images: gone.map((x) => ({ path: x.path, deletable: !db.aqImages.some((i) => i.path === x.path) })) };
    }
    case 'add_part_image': {
      const part = db.qparts.find((x) => x.id === a.p_part_id); if (!part) return { ok: false, reason: 'not_found' };
      const m = fileMeta.get(a.p_path); if (!m) return { ok: false, reason: 'not_uploaded' };
      const mine = (part.question_part_images ??= []); if (mine.length >= 3) return { ok: false, reason: 'limit' };
      let pos = mine.length; if (a.p_position != null && a.p_position < pos) { mine.filter((x) => x.position >= a.p_position).forEach((x) => { x.position += 1; }); pos = a.p_position; }
      const id = uid('pimg'); mine.push({ id, path: a.p_path, alt_text: a.p_alt ?? '', width: a.p_width, height: a.p_height, position: pos, mime_type: m.type });
      return { ok: true, id, position: pos };
    }
    case 'update_part_image': {
      const x = db.qparts.flatMap((pt) => pt.question_part_images ?? []).find((i) => i.id === a.p_id); if (x) x.alt_text = a.p_alt ?? ''; return { ok: true };
    }
    case 'remove_part_image': {
      const part = db.qparts.find((pt) => (pt.question_part_images ?? []).some((i) => i.id === a.p_id)); if (!part) return { ok: false };
      const x = part.question_part_images.find((i) => i.id === a.p_id);
      part.question_part_images = part.question_part_images.filter((i) => i !== x);
      part.question_part_images.filter((i) => i.position > x.position).forEach((i) => { i.position -= 1; });
      return { ok: true, path: x.path, deletable: !db.aqImages.some((i) => i.path === x.path) };
    }
    // images inside solutions (M19)
    case 'add_solution_image': {
      const m = fileMeta.get(a.p_path); if (!m) return { ok: false, reason: 'not_uploaded' };
      let mine;
      if (a.p_part_id) {
        const part = db.qparts.find((x) => x.id === a.p_part_id); if (!part) return { ok: false, reason: 'not_found' };
        mine = (part.question_part_solution_images ??= []);
      } else mine = db.qsolImages.filter((x) => x.question_id === a.p_question_id);
      if (mine.length >= 3) return { ok: false, reason: 'limit' };
      let pos = mine.length; if (a.p_position != null && a.p_position < pos) { mine.filter((x) => x.position >= a.p_position).forEach((x) => { x.position += 1; }); pos = a.p_position; }
      const id = uid('simg'); const row = { id, path: a.p_path, alt_text: a.p_alt ?? '', width: a.p_width, height: a.p_height, position: pos, mime_type: m.type };
      if (a.p_part_id) mine.push(row); else db.qsolImages.push({ ...row, question_id: a.p_question_id });
      return { ok: true, id, position: pos };
    }
    case 'update_solution_image': {
      const x = [...db.qsolImages, ...db.qparts.flatMap((pt) => pt.question_part_solution_images ?? [])].find((i) => i.id === a.p_id);
      if (x) x.alt_text = a.p_alt ?? ''; return { ok: true };
    }
    case 'remove_solution_image': {
      const q = db.qsolImages.find((i) => i.id === a.p_id);
      if (q) {
        db.qsolImages = db.qsolImages.filter((i) => i !== q);
        db.qsolImages.filter((i) => i.question_id === q.question_id && i.position > q.position).forEach((i) => { i.position -= 1; });
        return { ok: true, path: q.path, deletable: !db.aqSolImages.some((i) => i.path === q.path) };
      }
      const part = db.qparts.find((pt) => (pt.question_part_solution_images ?? []).some((i) => i.id === a.p_id)); if (!part) return { ok: false };
      const x = part.question_part_solution_images.find((i) => i.id === a.p_id);
      part.question_part_solution_images = part.question_part_solution_images.filter((i) => i !== x);
      part.question_part_solution_images.filter((i) => i.position > x.position).forEach((i) => { i.position -= 1; });
      return { ok: true, path: x.path, deletable: !db.aqSolImages.some((i) => i.path === x.path) };
    }
    case 'add_question_image': {
      const m = fileMeta.get(a.p_path); if (!m) return { ok: false, reason: 'not_uploaded' };
      const mine = db.qimages.filter((x) => x.question_id === a.p_question_id); if (mine.length >= 3) return { ok: false, reason: 'limit' };
      let pos = mine.length; if (a.p_position != null && a.p_position < pos) { mine.filter((x) => x.position >= a.p_position).forEach((x) => { x.position += 1; }); pos = a.p_position; }
      const id = uid('img'); db.qimages.push({ id, question_id: a.p_question_id, path: a.p_path, alt_text: a.p_alt ?? '', width: a.p_width, height: a.p_height, position: pos, mime_type: m.type });
      return { ok: true, id, position: pos };
    }
    case 'update_question_image': { const x = db.qimages.find((i) => i.id === a.p_id); if (x) x.alt_text = a.p_alt ?? ''; return { ok: true }; }
    case 'remove_question_image': {
      const x = db.qimages.find((i) => i.id === a.p_id); if (!x) return { ok: false };
      db.qimages = db.qimages.filter((i) => i !== x); db.qimages.filter((i) => i.question_id === x.question_id && i.position > x.position).forEach((i) => { i.position -= 1; });
      return { ok: true, path: x.path, deletable: !db.aqImages.some((i) => i.path === x.path) };
    }
    case 'list_join_requests': return [];
    case 'roster_list': return a.p_class_id === 'k1' ? (db.roster ??= [
      { id: 'r1', first_name: 'אביתר', last_name: 'משה', needs_id: false, id_masked: '••••••201', claimed: false },
      { id: 'r2', first_name: 'אילן', last_name: 'בר', needs_id: false, id_masked: '••••••502', claimed: false },
      { id: 'r3', first_name: 'נועה', last_name: 'לוי', needs_id: false, id_masked: '••••••318', claimed: true },
    ]) : [];
    case 'roster_remove': db.roster = (db.roster ?? []).filter((r) => r.id !== a.p_roster_id); return { ok: true };
    case 'create_join_link': {
      joinLinks().forEach((l) => { if (l.class_id === a.p_class_id) l.revoked_at = NOW(); });
      const exp = new Date(Date.now() + (a.p_days ?? 14) * 864e5).toISOString();
      db.joinLinks.push({ id: uid('jl'), class_id: a.p_class_id, token: uid('demo-join'), expires_at: exp, max_uses: a.p_max_uses ?? null, uses: 0, revoked_at: null });
      return { ok: true };
    }
    case 'revoke_join_link': joinLinks().forEach((l) => { if (l.class_id === a.p_class_id) l.revoked_at = NOW(); }); return { ok: true };
    case 'identity_backup_status': return { ok: false, reason: 'not_available' };
    case 'my_students_auth_status': return [];
    default: return { ok: true };
  }
}

// Demo only: a canned ai-review proposal (no AI call). One answer shows the teacher-only AI-use chip at "medium".
function demoAiReview(submissionId) {
  const suspicious = submissionId === 'sub-an-a1q2';
  return { status: 'ok', run_id: 'demo-run', result: {
    proposed_verdict: suspicious ? 'correct' : 'partial',
    teacher_analysis: suspicious ? 'הנוסחה והחישוב נכונים: $S_{20} = \\frac{20(3+79)}{2} = 820$.' : 'הדרך נכונה, אבל חסר הסבר איך נמצא האיבר האחרון.',
    proposed_student_feedback: suspicious ? 'חישוב נכון ומסודר. בפעם הבאה כתבו גם איך מצאתם את האיבר העשרים.' : 'כיוון נכון. הוסיפו את השלב שבו מוצאים את האיבר האחרון.',
    recommend_return_for_revision: false, return_for_revision_reason: 'טעות מקומית בלבד.', confidence: 0.8,
    needs_teacher_attention: false, warnings: [],
    ai_use_likelihood: suspicious ? 'medium' : 'low',
    ai_use_signals: suspicious ? ['כל התשובה הגיעה בהדבקה אחת', 'פחות משתי דקות פעילות מהפתיחה להגשה', 'שימוש בסימן · לכפל, שלא מופיע בשאר העבודות'] : [],
  } };
}

// demo: the questions of an assignment are edited for this tab (remove, undo, reorder, hint/solution settings). A removed
// row is kept aside, so the undo can bring back the same question with its text.
const removedAq = new Map(); // question_id → row
function aqWrite(method, params, body, wantObject) {
  const hit = (r) => [...params.entries()].every(([k, v]) => RESERVED.has(k) || matchRow(r, k, v));
  if (method === 'DELETE') {
    const gone = db.assignment_questions.filter(hit);
    for (const r of gone) if (r.question_id) removedAq.set(r.question_id, r);
    db.assignment_questions = db.assignment_questions.filter((r) => !hit(r));
    return J(gone);
  }
  if (method === 'PATCH') {
    const rows = db.assignment_questions.filter(hit);
    for (const r of rows) Object.assign(r, body ?? {});
    return J(rows);
  }
  if (method === 'POST') {
    const added = [].concat(body ?? []).map((f) => {
      const bank = (db.questions ?? []).find((q) => q.id === f.question_id);
      const base = removedAq.get(f.question_id) ?? { title: bank?.title ?? '', body_md: bank?.body_md ?? '', question_type: bank?.question_type ?? 'text', hint_count: 0, has_solution: false };
      const row = { ...base, ...f, id: uid('aq'), parent_id: null, snapshot_at: null };
      db.assignment_questions.push(row);
      return row;
    });
    return wantObject ? J(added[0] ?? {}, 201) : J(added, 201);
  }
  return J([]);
}

export async function demoFetch(input, init = {}) {
  const req = input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input));
  const method = (init.method ?? req?.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers ?? req?.headers ?? {});
  const wantObject = (headers.get('accept') ?? '').includes('object+json');
  const raw = init.body ?? null;
  let body = null; try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }

  if (url.pathname.startsWith('/auth/v1/user')) return J({ id: demoUserId(), aud: 'authenticated', role: 'authenticated', email: 'demo@example.invalid' });
  if (url.pathname.startsWith('/auth/')) return J({});
  const upload = url.pathname.match(/^\/storage\/v1\/object\/(question-images|class-files)\/(.+)$/);
  if (upload && method === 'POST') {
    const path = decodeURIComponent(upload[2]);
    const blob = raw instanceof FormData ? [...raw.values()].find((v) => v instanceof Blob) : raw instanceof Blob ? raw : null;
    if (blob) { files.set(path, URL.createObjectURL(blob)); fileMeta.set(path, { type: blob.type, size: blob.size }); }
    return J({ Key: `${upload[1]}/${path}`, Id: uid('o') });
  }
  if (url.pathname.startsWith('/storage/')) return J([]);
  if (url.pathname.startsWith('/functions/v1/ai-review')) { // a short, uneven wait, like a real call
    await new Promise((r) => setTimeout(r, 600 + Math.floor(Math.random() * 900)));
    return J(demoAiReview(body?.submission_id));
  }
  if (url.pathname.startsWith('/functions/v1/chat-push')) return J({ ok: true, sent: 0 }); // demo: phone notifications are not sent
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const out = rpc(url.pathname.split('/').pop(), body ?? {});
    return out?.__error ? J({ code: 'P0002', message: 'not found', details: '', hint: '' }, 400) : J(out);
  }
  const table = url.pathname.replace('/rest/v1/', '');
  if (method === 'POST' && table === 'assignments') { // a new assignment is kept for this tab, so the page it opens exists
    const row = addAssignment(Array.isArray(body) ? body[0] : body ?? {});
    return wantObject ? J(row, 201) : J([row], 201);
  }
  if (method === 'PATCH' && table === 'board_notifications') { // the student opened a board notification: it leaves the list
    const ids = (url.searchParams.get('id') ?? '').replace(/^in\.\(|\)$/g, '').split(',');
    for (const n of db.boardNotes) if (ids.includes(n.id)) n.read_at = NOW();
    return J([]);
  }
  if (method === 'DELETE' && (table === 'assignment_classes' || table === 'assignment_students')) { // demo: unlinking a class is kept for this tab
    const q = url.searchParams; const keep = (r) => ![...q.entries()].every(([k, v]) => RESERVED.has(k) || matchRow(r, k, v));
    const gone = db[table].filter((r) => !keep(r)); db[table] = db[table].filter(keep);
    return J(gone);
  }
  if (method === 'POST' && table === 'assignment_students') { // demo: a student ticked one by one is kept for this tab
    for (const r of [].concat(body ?? [])) if (!db.assignment_students.some((x) => x.assignment_id === r.assignment_id && x.student_id === r.student_id)) db.assignment_students.push({ assignment_id: r.assignment_id, student_id: r.student_id });
    return J([], 201);
  }
  if (table === 'assignment_questions' && method !== 'GET' && method !== 'HEAD') return aqWrite(method, url.searchParams, body, wantObject);
  if (method !== 'GET' && method !== 'HEAD') return J([], method === 'POST' ? 201 : 200); // plain table writes: acknowledged, not stored
  const source = (isStudent() && studentTables[table]) || tables[table] || (() => []);
  let rows = applyQuery(source(), url.searchParams);
  if (table === 'lesson_bundles') { const v = (url.searchParams.get('version_id') ?? '').replace(/^eq\./, ''); rows = [{ html: db.lessonHtmlByVersion?.[v] ?? db.lessonHtml }]; }
  const extra = (headers.get('prefer') ?? '').includes('count=exact') ? { 'content-range': `0-${Math.max(0, rows.length - 1)}/${rows.length}` } : {};
  if (wantObject) return rows.length ? J(rows[0], 200, extra) : J({ code: 'PGRST116', message: 'no rows', details: '', hint: '' }, 406);
  return J(rows, 200, extra);
}
