import lessonHtml from '../../docs/lessons/lesson-template.html?raw';
import bernoulliHtml from '../../docs/lessons/examples/bernoulli-stage.html?raw';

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

  const asg = (id, title, status, dueIn, course, n) => ({ id, title, status, due_at: dueIn == null ? null : day(dueIn), created_at: NOW, published_at: status === 'draft' ? null : day(-4),
    instructions_md: 'פתרו את השאלות. אפשר לשמור טיוטה ולהמשיך אחר כך.', programming_language: 'java', course_id: course, n });
  const assignments = [asg('a1', 'סדרות חשבוניות — תרגול', 'published', 3, 'c1', 30), asg('a2', 'לולאות ומערכים', 'published', 6, 'c2', 5),
    asg('a3', 'הסתברות מותנית', 'draft', 8, 'c1', 0), asg('a4', 'חזרה לבגרות — אלגברה', 'closed', -6, 'c1', 12), asg('a5', 'משוואות ריבועיות — חזרה', 'published', -2, 'c1', 30),
    // --- new assignment model (demo of the approved kinds); legacy ones above stay kind-less ---
    { ...asg('a6', 'תרגול מונחה — חדו״א, 10 תרגילים', 'published', null, 'c1', 12), kind: 'guided', response_mode: 'progress_only', submission_required: false, hints_enabled: true, hints_staged: true, answer_visibility: 'after_solved', solution_visibility: 'after_solved', tracking_level: 'progress', allow_late_submission: true },
    { ...asg('a7', 'הגשה במדעי המחשב — מערכים', 'published', 5, 'c2', 5), programming_language: 'csharp', kind: 'submission', response_mode: 'full_solution', submission_required: true, hints_enabled: true, hints_staged: true, answer_visibility: 'after_submission', solution_visibility: 'after_submission', tracking_level: 'full', allow_late_submission: true },
    { ...asg('a8', 'תרגול חופשי לפני המבחן', 'published', null, 'c1', 12), kind: 'free', response_mode: 'progress_only', submission_required: false, hints_enabled: true, hints_staged: false, answer_visibility: 'open', solution_visibility: 'open', tracking_level: 'minimal', allow_late_submission: true },
    // M20: an assignment where the teacher allowed running Java (CheerpJ, in the browser)
    { ...asg('a9', 'Java: קלט, תנאים ולולאות (עם הרצה)', 'published', 4, 'c2', 3), kind: 'submission', response_mode: 'full_solution', submission_required: true, hints_enabled: true, hints_staged: true, answer_visibility: 'after_submission', solution_visibility: 'after_submission', tracking_level: 'full', allow_late_submission: true, allow_code_run: true }];
  const assignment_students = [
    ...students.slice(0, 30).map((s) => ({ assignment_id: 'a1', student_id: s.id })),
    ...students.slice(42, 47).map((s) => ({ assignment_id: 'a2', student_id: s.id })),
    { assignment_id: 'a5', student_id: 's1' }, { assignment_id: 'a6', student_id: 's1' }, { assignment_id: 'a7', student_id: 's1' }, { assignment_id: 'a8', student_id: 's1' },
    ...[2, 3, 4, 5, 6, 7, 8].map((i) => ({ assignment_id: 'a6', student_id: `s${i}` })), ...[2, 3, 4, 5].map((i) => ({ assignment_id: 'a7', student_id: `s${i}` })), ...[2, 3, 4].map((i) => ({ assignment_id: 'a8', student_id: `s${i}` })), { assignment_id: 'a4', student_id: 's1' }, { assignment_id: 'a2', student_id: 's1' }, { assignment_id: 'a9', student_id: 's1' },
    { assignment_id: 'a1', student_id: 's48' }, { assignment_id: 'a1', student_id: 's50' }, { assignment_id: 'a2', student_id: 's50' },
    ...students.slice(1, 30).map((s) => ({ assignment_id: 'a5', student_id: s.id })),
  ];
  // class page (14.12): which assignments belong to which class, and who of the class submitted (teacher view)
  const assignment_classes = [['a1', 'k1'], ['a5', 'k1'], ['a6', 'k1'], ['a4', 'k1'], ['a2', 'k3'], ['a7', 'k3'], ['a9', 'k3']].map(([assignment_id, class_id]) => ({ assignment_id, class_id, created_at: NOW }));
  const teacherSubmitted = new Set([...students.slice(0, 18).map((s) => `a1:${s.id}`), ...students.slice(1, 9).map((s) => `a5:${s.id}`), ...students.slice(42, 44).map((s) => `a7:${s.id}`), 'a7:s3', 'a7:s5']);

  // ---- what the made-up student (s1) sees: questions, her answers and the teacher's released feedback
  course_enrollments.push({ course_id: 'c2', student_id: 's1', created_at: NOW, programming_language: null }); // enrolled, but in no class
  const TXT = ['מצאו את האיבר הכללי של הסדרה 3, 7, 11, …', 'חשבו את סכום 20 האיברים הראשונים', 'האם הסדרה 5, 9, 14, … חשבונית? נמקו', 'פתרו: x² − 5x + 6 = 0', 'כמה פתרונות יש למשוואה x² + 4 = 0? הסבירו', 'ציינו שימוש אחד לסדרה חשבונית בחיי היום־יום'];
  const mkQ = (a, n) => Array.from({ length: n }, (_, i) => ({ id: `${a}q${i + 1}`, assignment_id: a, position: i + 1, title: TXT[i % TXT.length],
    body_md: `${TXT[i % TXT.length]}\n\nהראו את דרך הפתרון.`, question_type: a === 'a2' && i % 2 ? 'code' : 'text', programming_language: 'java',
    starter_code: a === 'a2' && i % 2 ? 'public static int sum(int[] a) {\n  // your code here\n}\n' : null, hint_count: 2, has_solution: true, hint_policy: 'on_request', solution_policy: 'after_submit' }));
  const CALC = ['גזרו: f(x) = x³ − 3x', 'מצאו נקודות קיצון של f(x) = x² − 4x', 'חשבו אינטגרל: ∫(2x+1)dx מ-0 עד 3', 'מצאו את משוואת המשיק ל-y = x² בנקודה x = 1', 'חשבו גבול: lim (x→0) sin(x)/x', 'גזרו: f(x) = e^(2x)', 'מצאו שטח בין y = x ל-y = x² ', 'האם f(x) = |x| גזירה ב-0? נמקו', 'חשבו ∫ x·e^x dx', 'מצאו תחום עלייה של f(x) = x³ − 3x'];
  const mkNew = (a, n, o = {}) => Array.from({ length: n }, (_, i) => ({ id: `${a}q${i + 1}`, assignment_id: a, position: i + 1, title: o.titles?.[i % o.titles.length] ?? CALC[i % CALC.length],
    body_md: o.bodies?.[i] ?? `${o.titles?.[i % o.titles.length] ?? CALC[i % CALC.length]}`, question_type: o.type ?? 'text', programming_language: o.type === 'code' ? 'java' : null,
    starter_code: o.type === 'code' ? 'public static int f(int[] a) {\n  // your code here\n}\n' : null, hint_count: 2, has_solution: true, has_final_answer: true, hint_policy: 'on_request', solution_policy: 'after_submit' }));
  const A7_BODIES = [
    'כתבו פעולה בשם `Sum` שמקבלת מערך של מספרים שלמים ומחזירה את סכום כל האיברים בו.\n\nלדוגמה, עבור המערך הבא הפעולה תחזיר 15:\n\n```csharp\nint[] a = { 1, 2, 3, 4, 5 };\nConsole.WriteLine(Sum(a)); // 15\n```\n\nאם המערך ריק, הפעולה תחזיר 0.',
    'כתבו פעולה שמקבלת מערך של מספרים שלמים (לא ריק) ומחזירה את האיבר הגדול ביותר בו.',
    'כתבו פעולה שמקבלת מערך והופכת את סדר האיברים בו **באותו מערך**, בלי מערך עזר.\n\nלדוגמה, אחרי הקריאה לפעולה המערך הבא יכיל את האיברים 4, 3, 2, 1:\n\n```csharp\nint[] a = { 1, 2, 3, 4 };\nReverse(a);\n```\n\nשאלה למחשבה: כמה החלפות צריך לבצע במערך שאורכו אי־זוגי?',
  ];
  const A9_STARTERS = [
    'import java.util.Scanner;\n\npublic class Main\n{\n    public static void main(String[] args)\n    {\n        Scanner in = new Scanner(System.in);\n        int a = in.nextInt();\n        int b = in.nextInt();\n        // your code here\n    }\n}\n',
    'public class Main\n{\n    public static void main(String[] args)\n    {\n        for (int i = 1; i <= 10; i++)\n        {\n            // your code here\n        }\n    }\n}\n',
    'import java.util.Scanner;\n\npublic class Main\n{\n    public static void main(String[] args)\n    {\n        Scanner in = new Scanner(System.in);\n        int grade = in.nextInt();\n        // your code here\n    }\n}\n',
  ];
  const A9_QUESTIONS = mkNew('a9', 3, { type: 'code', titles: ['הגדול מבין שני מספרים', 'לוח הכפל של 7', 'ציון במילים'],
    bodies: ['קלטו שני מספרים שלמים והדפיסו את הגדול מביניהם.\n\nכשהתוכנית מחכה לקלט, כתבו מספר ולחצו Enter.', 'הדפיסו את 10 המכפלות הראשונות של 7, כל אחת בשורה נפרדת.', 'קלטו ציון (0 עד 100) והדפיסו: 90 ומעלה "excellent", 70 עד 89 "good", 55 עד 69 "pass", ומתחת ל־55 "fail".'] })
    .map((q, i) => ({ ...q, starter_code: A9_STARTERS[i] }));
  // the draft a3: questions still linked to the bank (question_id), one of them marked as a draft there, so the editor's
  // remove + undo can be tried in the demo (Yoav 31.12)
  const A3_TITLES = ['הסתברות מותנית: שתי קוביות', 'עץ הסתברויות: שליפה בלי החזרה', 'טבלה דו־ממדית: מגמה ומין', 'בדיקת אי־תלות של מאורעות'];
  const A3_QUESTIONS = mkNew('a3', 4, { titles: A3_TITLES,
    bodies: ['מטילים שתי קוביות. ידוע שסכום התוצאות הוא 8. מה ההסתברות שבאחת הקוביות יצא 3?', 'בכד 5 כדורים אדומים ו־3 כחולים. שולפים שני כדורים בלי החזרה. מה ההסתברות ששניהם באותו צבע?',
      'בשכבה 60% בנות. 30% מהבנות ו־20% מהבנים לומדים מדעי המחשב. בוחרים תלמיד שלומד מדעי המחשב: מה ההסתברות שזו בת?', 'נתון P(A) = 0.4, P(B) = 0.5, P(A∩B) = 0.2. האם המאורעות בלתי תלויים? נמקו.'] })
    .map((q, i) => ({ ...q, question_id: `bq-a3-${i + 1}`, bank_status: i === 1 ? 'draft' : 'ready', hint_count: 0, has_solution: false, snapshot_at: null }));
  const assignment_questions = [...mkQ('a1', 6), ...mkQ('a2', 4), ...mkQ('a4', 6), ...mkQ('a5', 5),
    ...mkNew('a6', 10), ...mkNew('a7', 3, { type: 'code', titles: ['סכום איברי מערך', 'מציאת המקסימום במערך', 'הפיכת מערך'], bodies: A7_BODIES }), ...mkNew('a8', 6), ...A9_QUESTIONS];
  // multi-part question (M8): a6q3 holds only the shared stem; each part is its own row (parent_id), with its own hints and answers
  const PARTS = [
    { label: null, points: 10, body_md: 'מצאו את נקודות הקיצון של הפונקציה וקבעו את סוגן.' },
    { label: null, points: 10, body_md: 'מצאו את תחומי העלייה והירידה של הפונקציה.' },
    { label: null, points: 5, body_md: 'שרטטו סקיצה של גרף הפונקציה.' },
  ];
  const stem = assignment_questions.find((q) => q.id === 'a6q3');
  Object.assign(stem, { title: 'חקירת פונקציה', body_md: 'נתונה הפונקציה $f(x) = x^3 - 3x^2$.', hint_count: 0, has_solution: false, has_final_answer: false });
  PARTS.forEach((pt, i) => assignment_questions.push({ ...stem, id: `a6q3p${i + 1}`, parent_id: 'a6q3', part_id: `dp${i + 1}`, position: i,
    part_label: pt.label, points: pt.points, body_md: pt.body_md, hint_count: 2, has_solution: true, has_final_answer: true }));
  assignment_questions.push(...A3_QUESTIONS); // last, so the other rows keep their places (the demo maps bank questions by index)
  const isStem = (q) => q.id === 'a6q3';
  // class-wide self-reports for the teacher view: questions 4 and 7 are clearly harder; some students tried fewer
  const demoProgress = () => {
    const out = [{ aq: 'a6q1', student_id: 's1', state: 'solved' }, { aq: 'a6q2', student_id: 's1', state: 'struggling' },
      { aq: 'a7q1', student_id: 's3', state: 'struggling' }, { aq: 'a7q3', student_id: 's4', state: 'gave_up' },
      // a7 marks: s3 and s5 submitted the whole assignment (every question marked), s2 and s4 are still working
      ...[['s2', 1, 'solved'], ['s2', 2, 'solved'], ['s3', 2, 'solved'], ['s3', 3, 'solved'], ['s4', 1, 'solved'], ['s4', 2, 'solved'],
        ['s5', 1, 'solved'], ['s5', 2, 'struggling'], ['s5', 3, 'solved']].map(([student_id, q, state]) => ({ aq: `a7q${q}`, student_id, state }))];
    for (let st = 2; st <= 8; st++) for (let q = 1; q <= 10; q++) {
      if ((st * 3 + q) % 5 === 0) continue;                                  // not tried
      const hard = q === 4 || q === 7;
      const r = (st * 7 + q * 3) % 10;
      const state = hard ? (r < 5 ? 'struggling' : r < 7 ? 'gave_up' : 'solved') : (r < 7 ? 'solved' : r < 9 ? 'struggling' : 'gave_up');
      if (q === 3) [1, 2, 3].forEach((p) => out.push({ aq: `a6q3p${p}`, student_id: `s${st}`, state: p === 3 && state === 'solved' && st % 2 ? 'struggling' : state }));
      else out.push({ aq: `a6q${q}`, student_id: `s${st}`, state });
    }
    return out;
  };
  const PART_FINAL = { a6q3p1: 'מקסימום ב-$(0, 0)$, מינימום ב-$(2, -4)$', a6q3p2: 'עולה ב-$x<0$ וב-$x>2$, יורדת ב-$0<x<2$', a6q3p3: 'גרף עם מקסימום ב-$(0,0)$ ומינימום ב-$(2,-4)$' };
  const finals = assignment_questions.filter((q) => q.has_final_answer).map((q, i) => ({ assignment_question_id: q.id, content_md: PART_FINAL[q.id] ?? (q.assignment_id === 'a7' ? 'פלט צפוי: 15' : `התשובה הסופית: $${i + 2}x$`) }));
  const ans = (aq, status, content) => ({ id: `an-${aq}`, assignment_question_id: aq, student_id: 's1', content, status, draft_saved_at: day(-1), submitted_at: status === 'submitted' ? day(-1) : null, created_at: NOW });
  const answers = [ans('a1q1', 'submitted', 'a_n = 4n − 1'), ans('a1q2', 'submitted', 'S = 20·(3+79)/2 = 820'), ans('a1q3', 'draft', 'הפרשים 4, 5 — לא קבוע'),
    ...Array.from({ length: 6 }, (_, i) => ans(`a4q${i + 1}`, 'submitted', 'פתרון מלא'))];
  const answer_submissions = answers.filter((x) => x.status === 'submitted').map((x, i) => ({ id: `sub-${x.id}`, answer_id: x.id, attempt_number: 1, content: x.content,
    submitted_at: x.submitted_at, feedback: x.assignment_question_id === 'a1q2' ? null : { verdict: i % 3 === 0 ? 'correct' : i % 3 === 1 ? 'partial' : 'correct',
      message_md: i % 3 === 1 ? 'כיוון נכון. שימו לב לחישוב האיבר האחרון.' : 'כל הכבוד.', released_at: day(-1), return_for_revision: false } }));
  // Other students' answers, seen only on the teacher's review screen: a few waiting answers so the
  // "AI proposal for every waiting answer" batch has something to do. Never part of the student's own view.
  const PEER = { a1q1: ['a_n = 3 + 4(n−1) = 4n − 1', 'a_n = 4n + 3', 'd = 4, a_1 = 3 → a_n = 4n − 1'], a1q2: ['S = 820', 'S_20 = 20(3 + 79)/2 = 820', 'S = 10 · 82 = 802'] };
  const peerAnswers = ['s2', 's3', 's4'].flatMap((st, i) => Object.keys(PEER).map((aq) => ({ id: `an-${aq}-${st}`, assignment_question_id: aq,
    student_id: st, content: PEER[aq][i], status: 'submitted', draft_saved_at: day(-1), submitted_at: day(-1), created_at: NOW })));
  // the C# submission (a7): questions 1-2 are submitted by s2-s5 (demoAiSignals); question 3 adds work in progress,
  // and the reveals below add hints / final answer / solution, so the teacher's progress grid shows every kind of chip (29.12)
  const A7 = { s2: [null, null, 'draft'], s4: [null, null, 'draft'], s3: [null, null, 'submitted'], s5: [null, null, 'submitted'] };
  Object.entries(A7).forEach(([st, row]) => row.forEach((status, i) => { if (status) peerAnswers.push({ id: `an-a7q${i + 1}-${st}`, assignment_question_id: `a7q${i + 1}`,
    student_id: st, content: i === 2 ? 'static void Reverse(int[] a) {\n  for (int i = 0; i < a.Length / 2; i++) {\n    int t = a[i]; a[i] = a[a.Length - 1 - i]; a[a.Length - 1 - i] = t;\n  }\n}' : 'static int Sum(int[] a) {\n  int s = 0;\n  foreach (int x in a) s += x;\n  return s;\n}', status, draft_saved_at: day(-1), submitted_at: status === 'submitted' ? day(-1) : null, created_at: NOW }); }));
  const rv7 = (q, st, kind, level = null) => ({ assignment_question_id: `a7q${q}`, student_id: st, kind, level, revealed_at: day(-1) });
  const peerReveals = [rv7(2, 's2', 'hint', 1), rv7(2, 's2', 'hint', 2), rv7(2, 's2', 'answer'), rv7(1, 's3', 'hint', 1),
    rv7(2, 's4', 'solution'), rv7(3, 's2', 'hint', 1), rv7(3, 's4', 'hint', 1), rv7(3, 's4', 'hint', 2), rv7(3, 's4', 'answer'), rv7(3, 's4', 'solution')];
  const peerSubmissions = peerAnswers.filter((x) => x.status === 'submitted').map((x) => ({ id: `sub-${x.id}`, answer_id: x.id, attempt_number: 1, content: x.content, submitted_at: x.submitted_at, feedback: null }));
  // M15 work-process counters (teacher's review screen). a1q2 looks like one ready answer pasted in a few minutes.
  const minsBefore = (iso, m) => new Date(Date.parse(iso) - m * 60000).toISOString();
  const activity = [
    { assignment_question_id: 'a1q1', student_id: 's1', first_opened_at: minsBefore(day(-1), 26), active_seconds: 1140, paste_count: 0, pasted_chars: 0, max_paste_chars: 0 },
    { assignment_question_id: 'a1q2', student_id: 's1', first_opened_at: minsBefore(day(-1), 3), active_seconds: 70, paste_count: 1, pasted_chars: 21, max_paste_chars: 21 },
  ];
  const hints = assignment_questions.filter((q) => !isStem(q)).flatMap((q) => [1, 2].map((level) => ({ assignment_question_id: q.id, level, content_md: level === 1 ? 'התחילו מחישוב ההפרש בין איברים עוקבים.' : 'השתמשו בנוסחת האיבר הכללי.' })));
  const solutions = assignment_questions.filter((q) => !isStem(q)).map((q) => ({ assignment_question_id: q.id, solution_code: null, explanation_md: 'פתרון לדוגמה עם הסבר שלב אחר שלב.' }));
  const posts = [
    { id: 'po1', body: 'שלום כיתה! השבוע ממשיכים בסדרות חשבוניות. התרגול נפתח במטלה החדשה.\n\n**ביום ראשון** נחזור על נוסחת האיבר הכללי ועל סכום של n איברים ראשונים. מי שפספס את השיעור הקודם, כדאי לעבור קודם על השיעורון.\n\nבמטלה יש 6 שאלות. אפשר להיעזר ברמזים, וכל שאלה נבדקת מיד. מועד ההגשה ביום חמישי בערב.\n\nבהצלחה!', pinned: true, comments_mode: 'open', comment_count: 1, created_at: day(-2), edited_at: null, author_name: 'דנה כהן', lesson: null, assignment: { id: 'a1', title: 'סדרות חשבוניות — תרגול' } },
    { id: 'po2', body: 'שיעורון חדש על פונקציות ריבועיות זמין. מומלץ לעבור עליו לפני המבחן.', pinned: false, comments_mode: 'locked', comment_count: 0, created_at: day(-5), edited_at: null, author_name: 'דנה כהן', lesson: { id: 'l1', title: 'פונקציות ריבועיות' }, assignment: null },
  ];

  let made = 0; // lessons are made in teaching order (the library lists a topic's lessons oldest first)
  // lesson_number (M27): most lessons carry one, a few do not (they come after the numbered ones in their topic)
  const lesson = (id, title, course, o) => ({ id, title, lesson_key: id, lesson_number: null, course_id: course, published_version_id: null, is_archived: false, updated_at: NOW, created_at: day(-40 + made++), topicIds: ['p1t1'], ...o });
  const lessons = [
    lesson('l1', 'פונקציות ריבועיות', 'c1', { lesson_number: '1.1', published_version_id: 'v1b' }),
    lesson('l2', 'משפט פיתגורס', 'c1', { lesson_number: '3.2', published_version_id: 'v2a', topicIds: ['p2t1'] }),
    lesson('l3', 'סדרות חשבוניות', 'c1', { lesson_number: '2.2', topicIds: ['p1t3'] }),
    lesson('l4', 'הסתברות בסיסית', 'c1', { topicIds: [] }),
    lesson('l5', 'לולאות for', 'c2', { lesson_number: '3.2', published_version_id: 'v5a', topicIds: ['q1t1'] }),
    lesson('l6', 'חקירת פונקציה (ישן)', 'c1', { is_archived: true }),
    // the library in the topic tree (18.12): one lesson on a whole unit, lessons on two topics (shown under both)
    lesson('l7', 'אי־שוויונות ריבועיים', 'c1', { lesson_number: '1.2', published_version_id: 'v7a', topicIds: ['p1', 'p1t1', 'p1t2'] }),
    lesson('l8', 'מה זו סדרה?', 'c1', { lesson_number: '2.1', published_version_id: 'v8a', topicIds: ['p1t3', 'p1t4'] }),
    lesson('l9', 'למה לומדים גאומטריה?', 'c1', { lesson_number: '3.1', published_version_id: 'v9a', topicIds: ['p2'] }),
    lesson('l10', 'משולשים דומים', 'c1', { lesson_number: '3.3', published_version_id: 'v10a', topicIds: ['p2t2'] }),
    lesson('l11', 'פיתגורס במעגל', 'c1', { published_version_id: 'v11a', topicIds: ['p2t1', 'p2t3'] }),
    lesson('l12', 'נגזרת: הרעיון', 'c1', { published_version_id: 'v12a', topicIds: ['p4t1'] }),
    lesson('l13', 'חקירת פונקציה צעד אחר צעד', 'c1', { published_version_id: 'v13a', topicIds: ['p4t2'] }),
    lesson('l14', 'הסתברות מותנית בטבלה', 'c1', { published_version_id: 'v14a', topicIds: ['p3t2'] }),
    lesson('l15', 'סכום סדרה חשבונית', 'c1', { lesson_number: '2.10', topicIds: ['p1t3'] }),
  ];
  const mk = (id, lesson_id, version_no, published) => ({ id, lesson_id, version_no, title: 'x', size_bytes: 18000 + version_no * 2300, origin: 'upload', restored_from: null, created_at: day(-10 + version_no), published_at: published ? NOW : null });
  const lesson_versions = [mk('v1a', 'l1', 1, false), mk('v1b', 'l1', 2, true), mk('v2a', 'l2', 1, true), mk('v3a', 'l3', 1, false), mk('v4a', 'l4', 1, false), mk('v5a', 'l5', 1, true), mk('v6a', 'l6', 1, false),
    ...[7, 8, 9, 10, 11, 12, 13, 14].map((n) => mk(`v${n}a`, `l${n}`, 1, true)), mk('v15a', 'l15', 1, false)];

  return {
    students,
    courses: [{ id: 'c1', title: 'מתמטיקה 5 יח״ל', code: null, description: 'אלגברה, גאומטריה, הסתברות וחדו״א', programming_language: 'java', is_archived: false, created_at: NOW, sort_order: 1 },
      { id: 'c2', title: 'מדעי המחשב', code: null, description: null, programming_language: 'java', is_archived: false, created_at: NOW, sort_order: 2 }],
    classes: [{ id: 'k1', title: 'יא׳ 1', course_id: 'c1' }, { id: 'k2', title: 'יב׳ 2', course_id: 'c1' }, { id: 'k3', title: 'קבוצת תכנות', course_id: 'c2' }, { id: 'k4', title: 'כיתה חדשה (ריקה)', course_id: 'c1' },
      // M12: the private student s48's personal page in math (opened once already); other private students' pages open on first visit
      { id: 'kp48', title: students[47].full_name, course_id: 'c1', kind: 'personal', personal_student_id: 's48', join_requires_approval: true }]
      .map((c, i) => ({ kind: 'class', personal_student_id: null, ...c, owner_id: 'me', created_at: day(-30 + i), join_requires_approval: c.join_requires_approval ?? false })),
    class_students: [...class_students, { class_id: 'kp48', course_id: 'c1', student_id: 's48' }],
    personalPosts: { kp48: [{ id: 'pp1', body: 'היי! העליתי לך דף נוסחאות וקישור לסרטון על סדרות. נתחיל מהמטלה החדשה ונדבר בשיעור הבא.', pinned: true, comments_mode: 'open', comment_count: 0, created_at: day(-1), edited_at: null, author_name: 'דנה כהן', lesson: null, assignment: { id: 'a1', title: 'סדרות חשבוניות — תרגול' } }] },
    course_enrollments, topics,
    topic_study_status: [...topic_study_status, ...topics.filter((t) => t.parent_id && t.course_id === 'c1').slice(0, 4)
      .map((t, j) => ({ class_id: 'kp48', course_id: 'c1', topic_id: t.id, status: j < 2 ? 'learned' : j === 2 ? 'learning' : 'not_learned' }))],
    assignments, assignment_students, assignment_classes: [...assignment_classes, { assignment_id: 'a1', class_id: 'kp48', created_at: NOW }], teacherSubmitted, lessons, lesson_versions,
    assignment_questions, answers, answer_submissions, peerAnswers, peerSubmissions, peerReveals, activity, hints, solutions, finals, progress: demoProgress(), submittedAt: {}, reopenedAt: { 'a7:s4': day(-1), 'a7:s5': day(-2) }, submittedBy: { 'a7:s5': 'auto' }, posts, reveals: [], lesson_early_access: [], lessonHtml, lessonHtmlByVersion: { v2a: bernoulliHtml },
    taGroups: [{ id: 'g1', name: 'כיתה ח׳ 3', students: 24, class_id: null }, { id: 'g2', name: 'יב׳ 2', students: 12, class_id: 'k2' }],
    // C5: the demo student's unread "new post on the board" notification (for the first post of יא׳ 1)
    boardNotes: [{ id: 'bn1', post_id: posts[0]?.id, class_id: 'k1', class_title: 'יא׳ 1', course_id: 'c1',
      excerpt: posts[0]?.body ?? '', created_at: NOW, read_at: null },
    { id: 'bn2', post_id: 'pp1', class_id: 'kp48', class_title: students[47].full_name, kind: 'personal', course_id: 'c1',
      excerpt: 'היי! העליתי לך דף נוסחאות וקישור לסרטון על סדרות.', created_at: NOW, read_at: null }],
  };
}
