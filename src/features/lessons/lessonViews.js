import { supabase } from '../../lib/supabaseClient';

// The student's mark beside each lesson (M31, ✅ Yoav 30.12): not seen yet (no row) · opened · completed (the ✓ on the
// last step). Stored in public.lesson_views, one row per lesson and student; the lesson page reports through
// record_lesson_view. What the student did inside the lesson stays on the device (lessonProgress.js).
//
// What this tab just reported is also kept here, so the list shows it at once when the student comes back, even
// before the report reaches the server, and even if it never does (no network, or the database does not have M31 yet).
const local = new Map(); // `${userId}:${lessonId}` -> { state: 'opened' | 'done', at: time it changed }
const FRESH_MS = 30_000;
const key = (userId, lessonId) => `${userId}:${lessonId}`;
const RANK = { new: 0, opened: 1, done: 2 };
const higher = (a, b) => (RANK[b] > RANK[a] ? b : a);

export const viewState = (row) => (!row ? 'new' : row.completed_at ? 'done' : 'opened');

// Reading never fails the page: without the table (or on any error) every lesson shows as not seen yet, plus what this tab reported.
export async function fetchMyLessonViews(userId) {
  const res = await supabase.from('lesson_views').select('lesson_id, completed_at').eq('student_id', userId);
  const states = new Map();
  if (!res.error) for (const r of res.data ?? []) states.set(r.lesson_id, viewState(r));
  for (const [k, v] of local) {
    const [u, lessonId] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)];
    if (u === userId) states.set(lessonId, higher(states.get(lessonId) ?? 'new', v.state));
  }
  return { data: states, error: null };
}

// Fire and forget: a failed report never blocks the lesson.
export function recordLessonView(userId, lessonId, completed = false) {
  if (!userId || !lessonId) return Promise.resolve();
  const k = key(userId, lessonId); const prev = local.get(k);
  const state = higher(prev?.state ?? 'new', completed ? 'done' : 'opened');
  if (state !== prev?.state) local.set(k, { state, at: Date.now() });
  return Promise.resolve(supabase.rpc('record_lesson_view', { p_lesson_id: lessonId, p_completed: completed })).catch(() => {});
}

// The state this tab moved a lesson to during the last half minute, or null. The list animates that mark when it shows
// it (nothing is consumed, so a second render never loses it).
export function freshState(userId, lessonId, now = Date.now()) {
  const v = local.get(key(userId, lessonId));
  return v && now - v.at < FRESH_MS ? v.state : null;
}

export function _resetLessonViewsForTests() { local.clear(); }
