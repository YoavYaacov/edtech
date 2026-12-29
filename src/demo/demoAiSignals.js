// Demo for the M18 AI-use signals on the review screen: made-up answers of four students to the first two questions of
// the CS assignment a7 ("הגשה במדעי המחשב — מערכים"), with the new work-process counters and answer snapshots.
//   s2 מאיה  ordinary work: typed, small slips, built step by step                → low
//   s3 יונתן pasted the question's own code and a line copied from a lesson        → low (shown as legitimate)
//   s4 תמר   one big paste from outside right after returning, LINQ, English comments, 1 minute → high
//   s5 איתי  question 2 is מאיה's code (with her slip), pasted from outside          → medium
const STARTER = 'public static int f(int[] a) {\n  // your code here\n}\n';
const mins = (iso, m) => new Date(Date.parse(iso) - m * 60000).toISOString();

const ANSWERS = {
  s2: {
    a7q1: 'public static int f(int[] a) {\n  int sum = 0;\n  for (int i = 0; i < a.Length; i++)\n  {\n    sum = sum + a[i];\n  }\n  return sum;\n}\n',
    a7q2: 'public static int f(int[] a) {\n  int max = a[0];\n  for (int i = 1; i < a.Length; i++)\n  {\n    if (a[i] > max)\n      max = a[i]\n  }\n  return max;\n}\n',
  },
  s3: {
    a7q1: 'public static int f(int[] a) {\n  // int[] a = { 1, 2, 3, 4, 5 };\n  int s = 0;\n  for (int i = 0; i < a.Length; i++)\n    s += a[i];\n  return s;\n}\n',
    a7q2: 'public static int f(int[] a) {\n  int big = a[0];\n  for (int i = 0; i < a.Length; i++) {\n    if (a[i] > big) big = a[i];\n  }\n  return big;\n}\n',
  },
  s4: {
    a7q1: 'public static int f(int[] a) {\n  // Return the sum of all elements in the array (0 for an empty array)\n  if (a == null || a.Length == 0) return 0;\n  return a.Sum();\n}\n',
    a7q2: 'public static int f(int[] a) {\n  // Find the maximum value using LINQ\n  return a.Max();\n}\n',
  },
  s5: {
    a7q1: 'public static int f(int[] a) {\n  int t = 0;\n  for (int k = 0; k < a.Length; k++) t += a[k];\n  return t;\n}\n',
    // the same code as מאיה's, including her missing semicolon
    a7q2: 'public static int f(int[] a) {\n  int max = a[0];\n  for (int i = 1; i < a.Length; i++)\n  {\n    if (a[i] > max)\n      max = a[i]\n  }\n  return max;\n}\n',
  },
};

const zero = { typed_chars: 0, q_paste_chars: 0, app_paste_chars: 0, ext_paste_count: 0, ext_pasted_chars: 0, ext_max_paste_chars: 0, ext_kept_chars: 0, return_paste_count: 0, return_paste_max_chars: 0 };
const ACT = {
  s2: { a7q1: { active_seconds: 540, typed_chars: 95 }, a7q2: { active_seconds: 600, typed_chars: 110 } },
  s3: { a7q1: { active_seconds: 480, paste_count: 2, pasted_chars: 66, max_paste_chars: 33, typed_chars: 60, q_paste_chars: 33, app_paste_chars: 33 },
    a7q2: { active_seconds: 420, typed_chars: 90 } },
  s4: { a7q1: { active_seconds: 60, paste_count: 1, pasted_chars: 140, max_paste_chars: 140, typed_chars: 3, ext_paste_count: 1, ext_pasted_chars: 140, ext_max_paste_chars: 140, ext_kept_chars: 138, return_paste_count: 1, return_paste_max_chars: 140 },
    a7q2: { active_seconds: 40, paste_count: 1, pasted_chars: 70, max_paste_chars: 70, typed_chars: 0, ext_paste_count: 1, ext_pasted_chars: 70, ext_max_paste_chars: 70, ext_kept_chars: 70, return_paste_count: 1, return_paste_max_chars: 70 } },
  s5: { a7q1: { active_seconds: 360, typed_chars: 55 },
    a7q2: { active_seconds: 150, paste_count: 1, pasted_chars: 100, max_paste_chars: 100, typed_chars: 2, ext_paste_count: 1, ext_pasted_chars: 100, ext_max_paste_chars: 100, ext_kept_chars: 98 } },
};

// Snapshots: מאיה builds her answer line by line; תמר's appears whole in one step.
function steps(final, n) {
  const ls = final.split('\n');
  const body = ls.slice(1, -2);
  return Array.from({ length: n }, (_, k) => [ls[0], ...body.slice(0, Math.ceil(((k + 1) * body.length) / (n + 1))), '}', ''].join('\n'));
}

export function addAiSignalsDemo(db, submittedAt) {
  db.snapshots ??= [];
  for (const [sid, byQ] of Object.entries(ANSWERS)) {
    for (const [aq, content] of Object.entries(byQ)) {
      const id = `an-${aq}-${sid}`;
      db.answers.push({ id, assignment_question_id: aq, student_id: sid, content, status: 'submitted', draft_saved_at: submittedAt, submitted_at: submittedAt, created_at: submittedAt });
      db.answer_submissions.push({ id: `sub-${id}`, answer_id: id, attempt_number: 1, content, submitted_at: submittedAt, feedback: null });
      const a = ACT[sid][aq];
      db.activity.push({ assignment_question_id: aq, student_id: sid, first_opened_at: mins(submittedAt, Math.round(a.active_seconds / 60) + 3),
        paste_count: 0, pasted_chars: 0, max_paste_chars: 0, ...zero, ...a });
      const snaps = sid === 's2' ? steps(content, 5) : sid === 's4' ? [content] : sid === 's3' ? steps(content, 3) : [];
      snaps.forEach((c, k) => db.snapshots.push({ assignment_question_id: aq, student_id: sid, taken_at: mins(submittedAt, (snaps.length - k) * 1.5), content: c }));
    }
  }
  return STARTER;
}
