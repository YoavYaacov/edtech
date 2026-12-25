// The code language (Java / C#) of bilingual lessons, per user and course.
// Order: the user's own last choice in a lesson of this course (this device) > the student's language in the course
// (set by the teacher) > the course's main language > Java. Kept in localStorage: a device preference, sent nowhere.
import { normalizeCodeLang } from './lessonSandbox';

const key = (userId, courseId) => `hevanti:code-lang:v1:${userId ?? '-'}:${courseId ?? '-'}`;

export function readCodeLang(userId, courseId) {
  try { const v = window.localStorage.getItem(key(userId, courseId)); return v === 'java' || v === 'csharp' ? v : null; } catch { return null; }
}
export function writeCodeLang(userId, courseId, lang) {
  try { window.localStorage.setItem(key(userId, courseId), normalizeCodeLang(lang)); } catch { /* storage blocked: the lesson still switches */ }
}
export function pickCodeLang({ saved, enrollment, course }) {
  if (saved === 'java' || saved === 'csharp') return saved;
  if (enrollment === 'java' || enrollment === 'csharp') return enrollment;
  return normalizeCodeLang(course);
}
