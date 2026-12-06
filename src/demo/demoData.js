import lessonHtml from '../../docs/lessons/lesson-template.html?raw';

// Made-up people and content for demo mode. Nothing here is real, and nothing ever leaves the browser.
const NOW = new Date().toISOString();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
const FIRST = ['נועה', 'אורי', 'מאיה', 'יונתן', 'תמר', 'איתי', 'שירה', 'דניאל', 'רוני', 'עידו', 'ליאור', 'גל', 'הילה', 'עומר', 'מיכל', 'אלון', 'נעמה', 'רותם', 'שקד', 'ניר'];
const LAST = ['כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'אברהם', 'פרידמן', 'שפירא', 'דהן', 'אזולאי', 'גולן', 'חדד', 'בן דוד', 'רוזן', 'אשכנזי'];
const person = (i) => ({ id: `s${i}`, full_name: `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}` });

export function makeDb() {
  const students = Array.from({ length: 52 }, (_, i) => person(i + 1));
  // s1..s30 → יא׳ 1 · s31..s42 → יב׳ 2 · s43..s47 → קבוצת תכנות · s48..s52 → private (no class); the empty class has nobody
  const classOf = (i) => (i <= 30 ? 'k1' : i <= 42 ? 'k2' : i <= 47 ? 'k3' : null);
  const class_students = students.map((s, idx) => ({ s, i: idx + 1 })).filter(({ i }) => classOf(i))
    .map(({ s, i }) => ({ class_id: classOf(i), course_id: classOf(i) === 'k3' ? 'c2' : 'c1', student_id: s.id }));
  const course_enrollments = students.flatMap((s, idx) => {
    const i = idx + 1; const rows = [];
    if (i <= 42 || i >= 48) rows.push({ course_id: 'c1', student_id: s.id });
    if ((i >= 43 && i <= 47) || i === 50 || i === 51) rows.push({ course_id: 'c2', student_id: s.id });
    return rows;
  }).map((r) => ({ ...r, created_at: NOW, programming_language: null }));

  const topics = [];
  const tree = { 'אלגברה': ['משוואות ריבועיות', 'אי־שוויונות', 'סדרות חשבוניות', 'סדרות הנדסיות'], 'גאומטריה': ['משפט פיתגורס', 'דמיון משולשים', 'מעגל'], 'הסתברות': ['הסתברות בסיסית', 'הסתברות מותנית'], 'חדו״א': ['נגזרות', 'חקירת פונקציה', 'אינטגרלים'] };
  let p = 0; for (const [parent, kids] of Object.entries(tree)) {
    const pid = `p${++p}`; topics.push({ id: pid, course_id: 'c1', parent_id: null, title: parent, position: p, is_archived: false });
    kids.forEach((k, j) => topics.push({ id: `${pid}t${j + 1}`, course_id: 'c1', parent_id: pid, title: k, position: j + 1, is_archived: false }));
  }
  [['לולאות', ['for ו־while', 'לולאות מקוננות']], ['מערכים', ['מערך חד־ממדי', 'חיפוש ומיון']]].forEach(([parent, kids], k) => {
    const pid = `q${k + 1}`; topics.push({ id: pid, course_id: 'c2', parent_id: null, title: parent, position: k + 1, is_archived: false });
    kids.forEach((t, j) => topics.push({ id: `${pid}t${j + 1}`, course_id: 'c2', parent_id: pid, title: t, position: j + 1, is_archived: false }));
  });
  const statusCycle = ['learned', 'learned', 'learning', 'not_learned'];
  const topic_study_status = [];
  topics.filter((t) => t.parent_id && t.course_id === 'c1').forEach((t, j) => {
    topic_study_status.push({ class_id: 'k1', course_id: 'c1', topic_id: t.id, status: statusCycle[j % 4] });
    topic_study_status.push({ class_id: 'k2', course_id: 'c1', topic_id: t.id, status: statusCycle[(j + 2) % 4] });
  });

  const asg = (id, title, status, dueIn, course, n) => ({ id, title, status, due_at: dueIn == null ? null : day(dueIn), created_at: NOW, programming_language: 'java', course_id: course, n });
  const assignments = [asg('a1', 'סדרות חשבוניות — תרגול', 'published', 3, 'c1', 30), asg('a2', 'לולאות ומערכים', 'published', 6, 'c2', 5),
    asg('a3', 'הסתברות מותנית', 'draft', 8, 'c1', 0), asg('a4', 'חזרה לבגרות — אלגברה', 'closed', -6, 'c1', 12)];
  const assignment_students = [
    ...students.slice(0, 30).map((s) => ({ assignment_id: 'a1', student_id: s.id })),
    ...students.slice(42, 47).map((s) => ({ assignment_id: 'a2', student_id: s.id })),
    { assignment_id: 'a1', student_id: 's48' }, { assignment_id: 'a1', student_id: 's50' }, { assignment_id: 'a2', student_id: 's50' },
  ];

  const lesson = (id, title, course, o) => ({ id, title, lesson_key: id, course_id: course, published_version_id: null, is_archived: false, updated_at: NOW, topicIds: ['p1t1'], ...o });
  const lessons = [
    lesson('l1', 'פונקציות ריבועיות', 'c1', { published_version_id: 'v1b' }),
    lesson('l2', 'משפט פיתגורס', 'c1', { published_version_id: 'v2a', topicIds: ['p2t1'] }),
    lesson('l3', 'סדרות חשבוניות', 'c1', { topicIds: ['p1t3'] }),
    lesson('l4', 'הסתברות בסיסית', 'c1', { topicIds: [] }),
    lesson('l5', 'לולאות for', 'c2', { published_version_id: 'v5a', topicIds: ['q1t1'] }),
    lesson('l6', 'חקירת פונקציה (ישן)', 'c1', { is_archived: true }),
  ];
  const mk = (id, lesson_id, version_no, published) => ({ id, lesson_id, version_no, title: 'x', size_bytes: 18000 + version_no * 2300, origin: 'upload', restored_from: null, created_at: day(-10 + version_no), published_at: published ? NOW : null });
  const lesson_versions = [mk('v1a', 'l1', 1, false), mk('v1b', 'l1', 2, true), mk('v2a', 'l2', 1, true), mk('v3a', 'l3', 1, false), mk('v4a', 'l4', 1, false), mk('v5a', 'l5', 1, true), mk('v6a', 'l6', 1, false)];

  return {
    students,
    courses: [{ id: 'c1', title: 'מתמטיקה 5 יח״ל', code: null, description: 'אלגברה, גאומטריה, הסתברות וחדו״א', programming_language: 'java', is_archived: false, created_at: NOW, sort_order: 1 },
      { id: 'c2', title: 'מדעי המחשב', code: null, description: null, programming_language: 'java', is_archived: false, created_at: NOW, sort_order: 2 }],
    classes: [{ id: 'k1', title: 'יא׳ 1', course_id: 'c1' }, { id: 'k2', title: 'יב׳ 2', course_id: 'c1' }, { id: 'k3', title: 'קבוצת תכנות', course_id: 'c2' }, { id: 'k4', title: 'כיתה חדשה (ריקה)', course_id: 'c1' }]
      .map((c, i) => ({ ...c, owner_id: 'me', created_at: day(-30 + i), join_requires_approval: false })),
    class_students, course_enrollments, topics, topic_study_status, assignments, assignment_students, lessons, lesson_versions,
    lesson_early_access: [], lessonHtml,
    taGroups: [{ id: 'g1', name: 'כיתה ח׳ 3', students: 24, class_id: null }, { id: 'g2', name: 'יב׳ 2', students: 12, class_id: 'k2' }],
  };
}
