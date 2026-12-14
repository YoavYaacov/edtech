// Pure helpers for the class page (cards). No data access here, so every rule is unit-tested.

// Assignments of one class. "Active" = published and not closed. Y = recipients who are members of THIS class
// (an assignment may go to several classes); X = those of them who submitted. Late = due date passed while
// someone still has not submitted. Assignments without a submission (guided / free practice) have no X.
export function classAssignments({ assignments = [], recipients = [] } = {}, memberIds = [], now = Date.now()) {
  const members = new Set(memberIds);
  const rows = assignments.map((a) => {
    const mine = recipients.filter((r) => r.assignment_id === a.id && members.has(r.student_id));
    const counts = a.submission_required !== false;
    const submitted = counts ? mine.filter((r) => r.submitted_at).length : null;
    const due = a.due_at ? new Date(a.due_at).getTime() : null;
    const late = a.status === 'published' && counts && due != null && due < now && submitted < mine.length;
    return { id: a.id, title: a.title, status: a.status, due_at: a.due_at, total: mine.length, submitted, late };
  });
  const byDue = (x, y) => (x.due_at ? new Date(x.due_at).getTime() : Infinity) - (y.due_at ? new Date(y.due_at).getTime() : Infinity);
  return {
    active: rows.filter((r) => r.status === 'published').sort((x, y) => Number(y.late) - Number(x.late) || byDue(x, y)),
    closed: rows.filter((r) => r.status === 'closed').sort((x, y) => -byDue(x, y)),
  };
}

// Study progress of the class over the lesson topics (level 2, not archived).
export function topicProgress(topics = [], statusMap = new Map()) {
  const kids = topics.filter((t) => t.parent_id && !t.is_archived);
  const of = (t) => statusMap.get(t.id) ?? 'not_learned';
  const learned = kids.filter((t) => of(t) === 'learned').length;
  const learning = kids.filter((t) => of(t) === 'learning');
  return { total: kids.length, learned, learning: learning.length, notLearned: kids.length - learned - learning.length, current: learning.map((t) => t.title) };
}

// The board card: pinned first, then newest; a short plain-text line from the markdown body.
export function boardPreview(posts = [], limit = 3) {
  const sorted = [...posts].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || new Date(b.created_at) - new Date(a.created_at));
  return sorted.slice(0, limit).map((p) => ({ ...p, line: plainLine(p.body) }));
}
export function plainLine(md = '') {
  return md.replace(/```[\s\S]*?```/g, ' ').replace(/\$\$?([^$]*)\$\$?/g, '$1').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_~`>#]+/g, '').replace(/\s+/g, ' ').trim();
}

// "New" marker for students (decision 4b: no notifications yet). The last visit is kept in this browser only.
const seenKey = (classId) => `board-seen:${classId}`;
export function readSeen(classId, storage = globalThis.localStorage) {
  try { return storage?.getItem(seenKey(classId)) ?? null; } catch { return null; }
}
export function markSeen(classId, iso = new Date().toISOString(), storage = globalThis.localStorage) {
  try { storage?.setItem(seenKey(classId), iso); } catch { /* private mode: no marker, nothing breaks */ }
}
// First visit (nothing stored) marks nothing: every post would otherwise look new.
export const isNewPost = (post, seen) => Boolean(seen) && new Date(post.created_at) > new Date(seen);

// ---- student side of the class page ----
// The student's own assignments in one subject. "Active" = published (not closed). Done = every question submitted.
// Late = due date passed and not done. Late ones first, then by due date; closed ones newest first.
export function studentAssignments(list = [], courseId, now = Date.now()) {
  const due = (a) => (a.due_at ? new Date(a.due_at).getTime() : Infinity);
  const rows = list.filter((a) => a.course_id === courseId).map((a) => {
    const done = a.total > 0 && a.submitted === a.total;
    return { id: a.id, title: a.title, status: a.status, due_at: a.due_at, total: a.total ?? 0, submitted: a.submitted ?? 0, done,
      late: a.status === 'published' && !done && a.due_at != null && due(a) < now };
  });
  return {
    active: rows.filter((r) => r.status === 'published')
      .sort((x, y) => Number(y.late) - Number(x.late) || Number(x.done) - Number(y.done) || due(x) - due(y)),
    closed: rows.filter((r) => r.status === 'closed').sort((x, y) => due(y) - due(x)),
  };
}
