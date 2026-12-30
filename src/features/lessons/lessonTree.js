// Pure helpers for the lesson library: lessons shown inside the topic tree (teacher and student).
// Each lesson is shown ONCE (26.12, Yoav). Its places are the most specific topics it is linked to (linked to "לולאות"
// and to "לולאת while" → "לולאת while"). One place → the lesson sits there. Several places → it sits once under their
// closest common topic ("מעגל" for "משוואת מעגל" + "משיק למעגל"), and the places' titles go on the card as `tags`.
// Places in different units: the unit with most places wins (tie → the first unit). Display only: the links themselves
// (which decide when a lesson opens) are untouched. Archived or unknown topics are ignored; no usable topic → `loose`.
import { buildTree, flattenTree } from '../../lib/topicTree';
import { unitHue } from '../../lib/topicColors';
import { compareLessonNumbers } from './lessonNumber';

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

// places (ids, ≥1) → { home, tags }: home = the closest topic that holds all places of the winning unit
export function homeOf(places, topicsById, order = new Map()) {
  const chain = (id) => { const out = []; let cur = topicsById.get(id); let guard = 0; while (cur && guard++ < 10) { out.unshift(cur.id); cur = topicsById.get(cur.parent_id); } return out; };
  const rank = (id) => order.get(id) ?? 1e9;
  const sorted = [...places].sort((a, b) => rank(a) - rank(b));
  if (sorted.length === 1) return { home: sorted[0], tags: [] };
  const byUnit = new Map();
  for (const id of sorted) { const root = chain(id)[0]; if (!byUnit.has(root)) byUnit.set(root, []); byUnit.get(root).push(id); }
  const group = [...byUnit.values()].reduce((best, g) => (g.length > best.length ? g : best));
  const chains = group.map(chain);
  let home = chains[0][0];
  for (let i = 0; i < chains[0].length && chains.every((c) => c[i] === chains[0][i]); i++) home = chains[0][i];
  if (group.length === 1) home = group[0];
  return { home, tags: sorted.map((id) => topicsById.get(id).title) };
}

// topics: rows of ONE course { id, parent_id, title, position, is_archived }; lessons: [{ id, topicIds: [] , ... }]
// → { units: [{ id, title, hue, lessons, children: [same shape, no hue], count }], loose: [lesson], total }
// Default (Yoav 30.12, after the numbering): no grouping by sub-topic. Each unit holds ONE list of its lessons in
// number order (1.1, 1.2 … 1.10, then lessons without a number), with no sub-topic tiles and no topic tags.
// { byTopic: true } keeps the older tree: tiles per topic and tags on lessons linked to several topics.
// Only branches that hold a lesson are kept. `count` = distinct lessons in the branch. The hue comes from the unit's
// place among ALL active units of the course, so a unit keeps its colour when other units have no lessons.
export function buildLessonTree(topics, lessons, { byTopic = false } = {}) {
  const active = topics.filter((t) => !t.is_archived);
  const byId = new Map(active.map((t) => [t.id, t]));
  const order = new Map(flattenTree(buildTree(active)).map((t, i) => [t.id, i]));
  const at = new Map(); const loose = [];
  for (const l of lessons) {
    const places = placementsOf(l.topicIds ?? [], byId);
    if (places.length === 0) { loose.push(l); continue; }
    const { home, tags } = homeOf(places, byId, order);
    if (!at.has(home)) at.set(home, []);
    at.get(home).push(tags.length > 0 ? { ...l, tags } : l);
  }
  // within a topic: by the lesson's number (1.1, 1.2 … 1.10, M27), then lessons without a number, oldest first
  // (the teacher builds lessons in teaching order)
  const byOrder = (a, b) => compareLessonNumbers(a.lesson_number, b.lesson_number)
    || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || a.title.localeCompare(b.title, 'he');
  for (const list of at.values()) list.sort(byOrder);
  loose.sort(byOrder);
  if (!byTopic) {
    // the unit of a lesson = the top of its home topic's chain; one list per unit, in number order
    const unitOf = (id) => { let cur = byId.get(id); let guard = 0; while (cur?.parent_id && byId.has(cur.parent_id) && guard++ < 10) cur = byId.get(cur.parent_id); return cur?.id; };
    const inUnit = new Map();
    for (const [home, list] of at) {
      const u = unitOf(home);
      if (!inUnit.has(u)) inUnit.set(u, []);
      inUnit.get(u).push(...list.map(({ tags, ...l }) => l));
    }
    for (const list of inUnit.values()) list.sort(byOrder);
    const units = buildTree(active)
      .map((u, i) => (inUnit.has(u.id) ? { id: u.id, title: u.title, lessons: inUnit.get(u.id), children: [], count: inUnit.get(u.id).length, hue: unitHue(i) } : null))
      .filter(Boolean);
    return { units, loose, total: [...inUnit.values()].flat().length + loose.length };
  }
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
  return { units, loose, total: [...at.values()].flat().length + loose.length };
}
