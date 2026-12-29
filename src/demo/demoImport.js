// Demo mode only: the question-file import (migration M14) for the in-memory database. It mirrors what the server RPCs
// do (idempotent batch, one question per file + ref, drafts, undo that keeps questions used in an assignment), so the
// whole flow can be tried in a preview without touching real data. The real rules live in M14 and are tested there.
import cs from './demoCsCourse.json';

const NOW = () => new Date().toISOString();
const rid = (p) => `${p}${Math.random().toString(36).slice(2, 10)}`;

// "מדעי המחשב - יסודות" with its real topic tree, so a file made by the helpers is recognised in the demo.
export function addDemoCsCourse(db) {
  if (db.courses.some((c) => c.id === cs.id)) return;
  db.courses.push({ id: cs.id, title: cs.title, code: cs.code ?? null, description: '', programming_language: cs.programming_language ?? 'java',
    is_archived: false, created_at: NOW(), sort_order: 3 });
  const walk = (nodes, parent) => nodes.forEach((n, i) => {
    db.topics.push({ id: n.id, course_id: cs.id, parent_id: parent, title: n.title, position: i + 1, is_archived: false });
    walk(n.children ?? [], n.id);
  });
  walk(cs.topics, null);
}

export function importTables(db) {
  return {
    question_import_batches: () => db.importBatches.map((b) => ({ ...b, question_import_items: [{ count: db.importItems.filter((x) => x.batch_id === b.id).length }] })),
    question_import_items: () => db.importItems,
  };
}

const result = (db, qid, existing) => {
  const parts = db.qparts.filter((x) => x.question_id === qid).sort((a, b) => a.position - b.position);
  return { ok: true, question_id: qid, existing, part_ids: parts.map((p) => p.id),
    images: db.qimages.filter((x) => x.question_id === qid).length, part_images: parts.map((p) => (p.question_part_images ?? []).length),
    solution_images: (db.qsolImages ?? []).filter((x) => x.question_id === qid).length,
    part_solution_images: parts.map((p) => (p.question_part_solution_images ?? []).length) };
};

// Returns undefined for names it does not handle.
export function importRpc(db, name, a) {
  db.importBatches ??= []; db.importItems ??= [];
  const batch = () => db.importBatches.find((b) => b.id === a.p_batch_id);
  switch (name) {
    case 'start_question_import_batch': {
      if (!batch()) db.importBatches.push({ id: a.p_batch_id, label: a.p_label, files: a.p_files ?? [], planned_count: a.p_planned ?? 0,
        status: 'importing', created_at: NOW(), finished_at: null, undone_at: null, undo_report: null });
      const b = batch(); return { ok: true, batch_id: b.id, status: b.status };
    }
    case 'import_question_item': {
      const b = batch(); if (!b) return { ok: false, reason: 'not_found' }; if (b.status !== 'importing') return { ok: false, reason: 'closed' };
      const key = `${a.p_file_sha256}:${a.p_ref}`;
      const had = db.importItems.find((x) => x.batch_id === b.id && x.item_key === key);
      if (had) return result(db, had.question_id, true);
      const p = a.p_question ?? {};
      const topics = new Set(db.topics.filter((t) => t.course_id === p.course_id).map((t) => t.id));
      if (!p.course_id) return { ok: false, reason: 'bad_input' };
      if ((p.topic_ids ?? []).some((t) => !topics.has(t))) return { ok: false, reason: 'bad_topic' };
      const qid = rid('iq');
      db.questions.unshift({ id: qid, course_id: p.course_id, title: p.title, body_md: p.body_md ?? '', difficulty: p.difficulty, status: 'draft',
        question_type: p.question_type ?? 'text', source_type: p.source_type ?? 'original', source_year: p.source_year ?? null, source_exam: p.source_exam ?? '',
        updated_at: NOW(), question_topics: (p.topic_ids ?? []).map((topic_id) => ({ topic_id })), question_hints: p.hints ?? [],
        question_solutions: p.solution ?? null, question_teacher_notes: p.teacher_notes ? { content_md: p.teacher_notes } : null, tags: p.tags ?? [],
        starter_code: p.starter_code ?? '', programming_language: p.programming_language ?? null, is_language_neutral: !!p.is_language_neutral, question_variants: [] });
      (a.p_parts ?? []).forEach((pt, i) => db.qparts.push({ id: rid('iqp'), question_id: qid, position: i, label: pt.label ?? '', body_md: pt.body_md ?? '',
        points: pt.points ?? null, question_part_hints: pt.hints ?? [], question_part_solutions: pt.solution ?? null, question_part_images: [] }));
      db.importItems.push({ batch_id: b.id, item_key: key, question_id: qid, file_sha256: a.p_file_sha256, ref: a.p_ref, created_at: NOW() });
      return result(db, qid, false);
    }
    case 'finish_question_import_batch': {
      const b = batch(); if (!b) return { ok: false, reason: 'not_found' };
      if (b.status === 'importing') { b.status = 'done'; b.finished_at = NOW(); }
      return { ok: true, status: b.status, count: db.importItems.filter((x) => x.batch_id === b.id).length };
    }
    case 'undo_question_import_batch': {
      const b = batch(); if (!b) return { ok: false, reason: 'not_found' };
      if (b.status === 'undone') return { ok: true, already: true, ...b.undo_report };
      const used = new Set((db.assignment_questions ?? []).map((x) => x.question_id).filter(Boolean));
      const rep = { archived: [], in_use: [], already_archived: [] };
      for (const it of db.importItems.filter((x) => x.batch_id === b.id)) {
        const q = db.questions.find((x) => x.id === it.question_id); if (!q) continue;
        if (used.has(q.id)) rep.in_use.push(q.id);
        else if (q.status === 'archived') rep.already_archived.push(q.id);
        else { q.status = 'archived'; q.updated_at = NOW(); rep.archived.push(q.id); }
      }
      b.status = 'undone'; b.undone_at = NOW(); b.undo_report = rep;
      return { ok: true, already: false, ...rep };
    }
    case 'restore_question_import_batch': {
      const b = batch(); if (!b) return { ok: false, reason: 'not_found' };
      if (b.status !== 'undone') return { ok: false, reason: 'not_undone' };
      let n = 0;
      for (const id of b.undo_report?.archived ?? []) {
        const q = db.questions.find((x) => x.id === id); if (q && q.status === 'archived') { q.status = 'draft'; n += 1; }
      }
      b.status = 'done'; b.undone_at = null;
      return { ok: true, restored: n };
    }
    default: return undefined;
  }
}
