// Teacher-side numbers from students' self-reports. "Tried" = reported anything; "solved" = reported solved.
// Neither is correctness. The database value 'struggling' means "wants to ask the teacher" (wording only; no schema change).
export function questionStats(questions, students, reports) {
  const ids = new Set(students.map((s) => s.id));
  return questions.map((q, i) => {
    const rs = reports.filter((r) => r.assignment_question_id === q.id && ids.has(r.student_id));
    const solved = rs.filter((r) => r.state === 'solved').length;
    const ask = rs.filter((r) => r.state === 'struggling').length;
    const gaveUp = rs.filter((r) => r.state === 'gave_up').length;
    return { id: q.id, index: q.label ?? i + 1, order: i, title: q.title, total: students.length, tried: rs.length, solved, ask, gaveUp };
  });
}
// Two separate groups per question (never merged): students who want to ask the teacher ("struggling" in the database) and students who gave up.
// Each lists the students' names; questions with nobody in the group are left out; most students first.
export function flagged(questions, students, reports) {
  const byId = new Map(students.map((s) => [s.id, s]));
  const group = (state) => questions.map((q, i) => {
    const names = reports.filter((r) => r.assignment_question_id === q.id && r.state === state && byId.has(r.student_id)).map((r) => byId.get(r.student_id).full_name || '');
    return { id: q.id, index: q.label ?? i + 1, order: i, title: q.title, names };
  }).filter((x) => x.names.length > 0).sort((a, b) => b.names.length - a.names.length || a.order - b.order);
  return { ask: group('struggling'), gaveUp: group('gave_up') };
}
// what the panel should show for this assignment: legacy keeps the old table untouched
export function panelMode(assignment) {
  if (!assignment?.kind) return 'legacy';
  if (assignment.tracking_level === 'minimal') return 'minimal';
  return assignment.response_mode === 'progress_only' ? 'progress_only' : 'with_answers';
}
