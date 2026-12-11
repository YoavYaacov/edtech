// Teacher-side numbers from students' self-reports. "Tried" = reported anything; "solved" = reported solved.
// Neither is correctness. Struggling and gave-up are "stuck".
export function questionStats(questions, students, reports) {
  const ids = new Set(students.map((s) => s.id));
  return questions.map((q, i) => {
    const rs = reports.filter((r) => r.assignment_question_id === q.id && ids.has(r.student_id));
    const solved = rs.filter((r) => r.state === 'solved').length;
    const stuck = rs.filter((r) => r.state === 'struggling' || r.state === 'gave_up').length;
    return { id: q.id, index: i + 1, title: q.title, total: students.length, tried: rs.length, solved, stuck };
  });
}
// hardest first: most students stuck, then lowest solved; questions nobody is stuck on are left out
export const hardest = (stats, n = 3) =>
  stats.filter((s) => s.stuck > 0).sort((a, b) => b.stuck - a.stuck || a.solved - b.solved || a.index - b.index).slice(0, n);
// what the panel should show for this assignment: legacy keeps the old table untouched
export function panelMode(assignment) {
  if (!assignment?.kind) return 'legacy';
  if (assignment.tracking_level === 'minimal') return 'minimal';
  return assignment.response_mode === 'progress_only' ? 'progress_only' : 'with_answers';
}
