// Pure helpers for the question picker's summary bar. `selected`: [{ id, difficulty, topicIds[] }].
// A question's "topic" for the summary is its first topic's level-2 ancestor (or itself when it is a unit / level-2).
// Questions with no topic stay selectable and are counted under `null` (no catalog is ever required).
export function summaryTopicOf(topicIds, topicsById) {
  let id = topicIds?.[0] ?? null;
  if (!id || !topicsById.has(id)) return null;
  for (let guard = 0; guard < 4; guard += 1) {
    const t = topicsById.get(id); const parent = t.parent_id ? topicsById.get(t.parent_id) : null;
    if (!parent || !parent.parent_id) return id; // unit or level-2
    id = parent.id;
  }
  return id;
}

export function summarize(selected, topicsById) {
  const byDifficulty = new Map(); const byTopic = new Map();
  for (const q of selected) {
    byDifficulty.set(q.difficulty ?? null, (byDifficulty.get(q.difficulty ?? null) ?? 0) + 1);
    const tid = summaryTopicOf(q.topicIds, topicsById);
    byTopic.set(tid, (byTopic.get(tid) ?? 0) + 1);
  }
  const toRows = (m) => [...m.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
  return { total: selected.length, byDifficulty: toRows(byDifficulty), byTopic: toRows(byTopic) };
}
