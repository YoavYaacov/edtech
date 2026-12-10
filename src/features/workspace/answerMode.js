// A text question counts as "mathematical" when its body contains a formula ($…$ or $$…$$). Until a dedicated question type
// exists (it needs a database change), this decides whether the student gets the full math answer editor
// (generous space, formula button always visible) instead of the compact one.
export function isMathQuestion(q) {
  if (!q || q.question_type === 'code') return false;
  return /\$\$[\s\S]+?\$\$|\$[^$\n]+\$/.test(q.body_md ?? '');
}
