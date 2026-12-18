// Pure helpers for the lesson library: lessons shown inside the topic tree (teacher and student).
// A lesson appears under EVERY topic it is linked to, except a topic whose descendant is also linked to the same
// lesson (linked to "לולאות" and to "לולאת while" → shown only under "לולאת while"). A lesson linked to a unit only is
// shown at the unit's top. Archived or unknown topics are ignored; a lesson with no usable topic goes to `loose`.
import { buildTree } from '../../lib/topicTree';
import { unitHue } from '../../lib/topicColors';

// topicIds of one lesson → the ids it is shown under
export function placementsOf(topicIds, topicsById) {
  const linked = [...new Set(topicIds)].filter((id) => topicsById.has(id));
  const ancestorsOf = (id) => {
    const out = new Set(); let cur = topicsById.get(id); let guard = 0;
    while (cur?.parent_id && guard++ < 10) { out.add(cur.parent_id); cur = topicsById.get(cur.parent_id); }
    return out;
  };
  const covered = new Set(linked.flatMap((id) => [...ancestorsOf(id)]));
  return linked.filter((id) => !covered.has(id));
}

// topics: rows of ONE course { id, parent_id, title, position, is_archived }; lessons: [{ id, topicIds: [] , ... }]
// → { units: [{ id, title, hue, lessons, children: [same shape, no hue], count }], loose: [lesson], total }
// Only branches that hold a lesson are kept. `count` = distinct lessons in the branch. The hue comes from the unit's
// place among ALL active units of the course, so a unit keeps its colour when other units have no lessons.
export function buildLessonTree(topics, lessons) {
  const active = topics.filter((t) => !t.is_archived);
  const byId = new Map(active.map((t) => [t.id, t]));
  const at = new Map(); const loose = [];
  for (const l of lessons) {
    const places = placementsOf(l.topicIds ?? [], byId);
    if (places.length === 0) loose.push(l);
    for (const id of places) { if (!at.has(id)) at.set(id, []); at.get(id).push(l); }
  }
  // the teacher builds lessons in teaching order, so within a topic the oldest lesson comes first
  const order = (a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || a.title.localeCompare(b.title, 'he');
  for (const list of at.values()) list.sort(order);
  loose.sort(order);
  const shape = (node) => {
    const children = node.children.map(shape).filter(Boolean);
    const own = at.get(node.id) ?? [];
    const ids = new Set([...own.map((l) => l.id), ...children.flatMap((c) => [...c.ids])]);
    if (ids.size === 0) return null;
    return { id: node.id, title: node.title, lessons: own, children, count: ids.size, ids };
  };
  const strip = ({ ids, children, ...rest }) => ({ ...rest, children: children.map(strip) });
  const units = buildTree(active)
    .map((u, i) => { const s = shape(u); return s && { ...strip(s), hue: unitHue(i) }; })
    .filter(Boolean);
  const placed = new Set([...at.values()].flat().map((l) => l.id));
  return { units, loose, total: placed.size + loose.filter((l) => !placed.has(l.id)).length };
}
