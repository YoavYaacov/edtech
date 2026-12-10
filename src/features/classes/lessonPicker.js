// Pure helpers of the lesson picker in the board form (approved 2026-12-08: search + filter by main unit, with two
// context shortcuts: "learning now" and "next in line").
import { buildTree } from '../../lib/topicTree';

// topicId -> the id of its unit (level 1) and of its main topic (level 2)
export function topicIndex(topics) {
  const byId = new Map(topics.map((t) => [t.id, t]));
  const idx = new Map();
  for (const t of topics) {
    let cur = t; const chain = [t];
    while (cur.parent_id && byId.has(cur.parent_id)) { cur = byId.get(cur.parent_id); chain.unshift(cur); }
    idx.set(t.id, { unitId: chain[0].id, mainId: (chain[1] ?? chain[0]).id, subId: chain[2]?.id ?? null });
  }
  return idx;
}

export function unitsOf(topics) {
  return buildTree(topics.filter((t) => !t.is_archived)).map((u) => ({ id: u.id, title: u.title }));
}

// Main topics of one unit, and sub-topics (level 3) of one main topic, in course order — for the second and third filter rows.
export function mainsOf(topics, unitId) {
  if (!unitId) return [];
  return buildTree(topics.filter((t) => !t.is_archived)).find((u) => u.id === unitId)?.children?.map((m) => ({ id: m.id, title: m.title })) ?? [];
}
export function subsOf(topics, unitId, mainId) {
  if (!unitId || !mainId) return [];
  const main = buildTree(topics.filter((t) => !t.is_archived)).find((u) => u.id === unitId)?.children?.find((m) => m.id === mainId);
  return (main?.children ?? []).map((x) => ({ id: x.id, title: x.title }));
}

const norm = (s) => String(s ?? '').toLowerCase().trim();

// lessons: [{ id, title, topics: [{ topic_id }] }]
export function filterLessons(lessons, topics, { query = '', unitId = '', mainId = '', subId = '' } = {}) {
  const idx = topicIndex(topics);
  const q = norm(query);
  return lessons.filter((l) => {
    if (q && !norm(l.title).includes(q)) return false;
    if (unitId && !(l.topics ?? []).some((x) => idx.get(x.topic_id)?.unitId === unitId)) return false;
    if (mainId && !(l.topics ?? []).some((x) => idx.get(x.topic_id)?.mainId === mainId)) return false;
    // a sub-topic filter matches lessons linked to exactly that sub-topic
    if (subId && !(l.topics ?? []).some((x) => x.topic_id === subId)) return false;
    return true;
  });
}

// statusMap: Map(topicId -> 'not_learned'|'learning'|'learned'). Returns up to one lesson per shortcut.
export function suggestLessons(lessons, topics, statusMap) {
  if (!topics.length || !statusMap) return { learning: null, next: null };
  const idx = topicIndex(topics);
  const tree = buildTree(topics.filter((t) => !t.is_archived));
  const mains = tree.flatMap((u) => u.children); // main topics in course order
  const statusOfMain = (m) => statusMap.get(m.id) ?? 'not_learned';
  const lessonFor = (main) => lessons.find((l) => (l.topics ?? []).some((x) => idx.get(x.topic_id)?.mainId === main.id));
  let learning = null; let next = null; let lastLearningIdx = -1;
  mains.forEach((m, i) => { if (statusOfMain(m) === 'learning') { lastLearningIdx = i; if (!learning) learning = lessonFor(m) ?? null; } });
  for (let i = lastLearningIdx + 1; i < mains.length && !next; i += 1) {
    if (statusOfMain(mains[i]) === 'not_learned') next = lessonFor(mains[i]) ?? null;
  }
  return { learning, next };
}
