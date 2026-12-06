// Mirrors private.topic_anchor_open / private.lesson_available (supabase/migrations/20261117000300_lessons.sql)
// for DISPLAY only: the database stays the one that decides. Pure functions, no I/O.
const OPEN = new Set(['learning', 'learned']);

function anchorsOf(topicId, byId, children) {
  const t = byId.get(topicId);
  if (!t) return [];
  if (!t.parent_id) return (children.get(t.id) ?? []).filter((c) => !c.is_archived).map((c) => c.id); // unit → its main topics
  const p = byId.get(t.parent_id);
  if (p && !p.parent_id) return [t.id]; // main topic → itself
  return p ? [p.id] : []; // sub-topic → its parent
}

// → Map(classId → 'open' | 'early' | 'none'). 'open' wins when both hold.
export function classStates({ lessonTopicIds, topics, statuses, classes, early }) {
  const byId = new Map(topics.map((t) => [t.id, t]));
  const children = new Map();
  topics.forEach((t) => { if (t.parent_id) children.set(t.parent_id, [...(children.get(t.parent_id) ?? []), t]); });
  const live = lessonTopicIds.filter((id) => byId.get(id) && !byId.get(id).is_archived);
  const anchors = new Set(live.flatMap((id) => anchorsOf(id, byId, children)));
  const out = new Map();
  for (const c of classes) {
    const open = statuses.some((s) => s.class_id === c.id && anchors.has(s.topic_id) && OPEN.has(s.status));
    out.set(c.id, open ? 'open' : early.includes(c.id) ? 'early' : 'none');
  }
  return out;
}

// Distinct students (a student in two classes counts once) across the given classes.
export function distinctStudents(classes, ids) {
  const set = new Set();
  classes.filter((c) => ids.has(c.id)).forEach((c) => (c.members ?? []).forEach((m) => set.add(m.student_id)));
  return set.size;
}

export const availableClassIds = (states) => new Set([...states].filter(([, s]) => s !== 'none').map(([id]) => id));
