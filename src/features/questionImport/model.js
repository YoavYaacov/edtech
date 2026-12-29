// Pure logic of the import page: checks every file, finds duplicates (against the bank, between files and inside a file)
// and decides which questions go in by default. The page keeps the teacher's edits and choices; this only computes.
import { validateFile, norm } from './validate';
import { buildPayload, fingerprint, questionFingerprint } from './payload';

export const fileKey = (f) => f.id;
export const questionKey = (f, i) => `${f.id}:${i}`;

// bank: [{ id, title, body_md, course_id, question_parts: [{ body_md, position }] }]
export function indexBank(bank) {
  const byPrint = new Map(); const byTitle = new Map();
  for (const b of bank ?? []) {
    const parts = [...(b.question_parts ?? [])].filter((p) => typeof p.body_md === 'string').sort((x, y) => (x.position ?? 0) - (y.position ?? 0)).map((p) => p.body_md);
    const k = `${b.course_id}#${fingerprint(b.body_md ?? '', parts)}`;
    if (!byPrint.has(k)) byPrint.set(k, b);
    const t = `${b.course_id}#${norm(b.title)}`;
    if (!byTitle.has(t)) byTitle.set(t, b);
  }
  return { byPrint, byTitle };
}

// files: [{ id, name, sha256, data, images, loadError, courseOverride }]
// choices: Map questionKey → true (include) | false (exclude), only where the teacher decided
// imported: [{ file_sha256, created_at }] files already imported (any batch)
export function analyze(files, courses, bankIndex, imported, choices) {
  const seen = new Map(); // fingerprint (per course) → 'file name · ref'
  const importedAt = new Map((imported ?? []).map((x) => [x.file_sha256, x.created_at]));
  const sameFileSeen = new Map(); // sha → first file name in this run
  return files.map((f) => {
    if (f.loadError) return { file: f, loadError: f.loadError, fileIssues: [], questions: [], course: null };
    const dupOfFile = sameFileSeen.get(f.sha256) ?? null;
    if (!dupOfFile) sameFileSeen.set(f.sha256, f.name);
    const v = validateFile(f.data, f.images, courses, { courseOverride: f.courseOverride });
    const fileIssues = v.issues.filter((x) => x.q == null);
    const qs = Array.isArray(f.data?.questions) ? f.data.questions : [];
    const alreadyImported = importedAt.get(f.sha256) ?? null;
    const questions = qs.map((q, i) => {
      const issues = v.issues.filter((x) => x.q === i);
      const errors = issues.filter((x) => x.level === 'error').length;
      const key = questionKey(f, i);
      let dup = null; let sameTitle = null;
      if (q && typeof q === 'object' && v.course) {
        const print = `${v.course.id}#${questionFingerprint(q)}`;
        const inBank = bankIndex.byPrint.get(print);
        if (inBank) dup = { kind: 'bank', title: inBank.title, id: inBank.id };
        else if (seen.has(print)) dup = { kind: 'repeat', where: seen.get(print) };
        else seen.set(print, `${f.name} · ${q.ref ?? i + 1}`);
        if (!inBank) {
          const t = bankIndex.byTitle.get(`${v.course.id}#${norm(q.title)}`);
          if (t) sameTitle = { title: t.title, id: t.id };
        }
      }
      const reasons = [];
      if (errors) reasons.push('errors');
      if (dup) reasons.push(dup.kind);
      if (alreadyImported) reasons.push('imported');
      if (dupOfFile) reasons.push('sameFile');
      const blocked = errors > 0 || fileIssues.some((x) => x.level === 'error');
      const choice = choices.get(key);
      const included = !blocked && (choice ?? reasons.length === 0);
      return { key, index: i, q, ref: q?.ref ?? String(i + 1), title: typeof q?.title === 'string' ? q.title : '', issues, errors,
        warnings: issues.length - errors, dup, sameTitle, reasons, blocked, included, topicIds: v.topicIds[i] ?? [] };
    });
    return { file: f, fileIssues, questions, course: v.course, alreadyImported, dupOfFile };
  });
}

export function summarize(analysis) {
  const qs = analysis.flatMap((a) => a.questions);
  return {
    files: analysis.length,
    questions: qs.length,
    included: qs.filter((q) => q.included).length,
    errors: qs.filter((q) => q.errors).length + analysis.filter((a) => a.loadError || a.fileIssues.some((x) => x.level === 'error')).length,
    duplicates: qs.filter((q) => q.dup).length,
    parts: qs.filter((q) => q.included).reduce((n, q) => n + (Array.isArray(q.q?.parts) ? q.q.parts.length : 0), 0),
  };
}

// What the import sends, for the questions that go in.
export function importItems(analysis) {
  const items = [];
  for (const a of analysis) {
    if (!a.course) continue;
    for (const x of a.questions.filter((y) => y.included)) {
      const payload = buildPayload(a.file.data, x.q, { courseId: a.course.id, topicIds: x.topicIds });
      const img = (list) => (Array.isArray(list) ? list : []).map((im) => ({ name: im.file, alt: im.alt, ...a.file.images[im.file] }))
        .filter((im) => im.blob);
      items.push({ key: x.key, fileName: a.file.name, sha256: a.file.sha256, ref: x.ref, title: x.title, payload,
        images: img(x.q.images), partImages: (x.q.parts ?? []).map((p) => img(p?.images)),
        solutionImages: img(x.q.solution?.images), partSolutionImages: (x.q.parts ?? []).map((p) => img(p?.solution?.images)) });
    }
  }
  return items;
}

// The batch's record of its files (kept on the server for the batches list).
export function batchFiles(analysis) {
  return analysis.filter((a) => a.course && a.questions.some((q) => q.included)).map((a) => ({
    name: a.file.name, sha256: a.file.sha256, course_id: a.course.id, course: a.course.title,
    batch: typeof a.file.data?.batch === 'string' ? a.file.data.batch : null, questions: a.questions.filter((q) => q.included).length,
  }));
}

// Edits the teacher made in the preview: they change the file's data, and the file is checked again.
export function editQuestion(data, i, patch) {
  const questions = data.questions.map((q, j) => {
    if (j !== i) return q;
    const next = { ...q, ...patch };
    if ('topic_ids' in patch) delete next.topic_paths; // topics picked by hand replace the file's paths
    return next;
  });
  return { ...data, questions };
}
export function replaceQuestion(data, i, q) {
  return { ...data, questions: data.questions.map((x, j) => (j === i ? q : x)) };
}
