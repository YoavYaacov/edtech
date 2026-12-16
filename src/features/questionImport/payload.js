// Turns one question of a checked file into what save_question and save_question_parts take (the same mapping as the
// helpers' questions.py payloads()). Images are not part of it: they are uploaded after the question exists.
import { norm } from './validate';

const SOL_KEYS = ['solution_code', 'explanation_md', 'final_answer_md'];
const sol = (s) => Object.fromEntries(SOL_KEYS.map((k) => [k, typeof s?.[k] === 'string' ? s[k] : '']));
const hints = (h) => (Array.isArray(h) ? h.map((x) => ({ level: x.level, content_md: x.content_md })) : []);

export function buildPayload(data, q, { courseId, topicIds }) {
  const src = data.source ?? {};
  const batch = typeof data.batch === 'string' ? data.batch : null;
  const tags = [...new Set([...(q.tags ?? []).map((t) => String(t).trim()).filter(Boolean), ...(batch ? [batch] : [])])].slice(0, 30);
  const neutral = q.is_language_neutral === true;
  const question = {
    course_id: courseId,
    title: String(q.title).trim(),
    body_md: q.body_md ?? '',
    question_type: q.question_type ?? 'text',
    programming_language: neutral ? null : (q.programming_language ?? null),
    is_language_neutral: neutral,
    starter_code: q.starter_code ?? '',
    difficulty: q.difficulty,
    source_type: src.type ?? 'original',
    source_year: src.year ?? null,
    source_exam: String(src.name ?? '').slice(0, 200),
    tags,
    topic_ids: topicIds,
    hints: hints(q.hints),
    solution: sol(q.solution),
    teacher_notes: q.teacher_notes ?? '',
    status: 'draft',
  };
  const parts = (q.parts ?? []).map((p) => ({
    label: String(p.label ?? '').trim(), body_md: p.body_md, points: p.points ?? null, hints: hints(p.hints), solution: sol(p.solution),
  }));
  return { question, parts };
}

// What two questions must share to count as "the same question": the body and every part's body, normalised.
export function fingerprint(body, partBodies = []) {
  return `${norm(body)}|${partBodies.map(norm).join('|')}`;
}
export const questionFingerprint = (q) => fingerprint(q?.body_md ?? '', (Array.isArray(q?.parts) ? q.parts : []).map((p) => p?.body_md ?? ''));
