// Runs one import: opens the batch, saves the questions one by one (each in one transaction on the server) and uploads
// their images. Running it again with the same batch id never creates a question twice: the server returns the question
// it already made for that file + ref, and images that are already there are skipped.
import { prepareImage } from '../questions/imageFile';
import { addQuestionImage } from '../questions/questionImagesApi';
import { currentUserId, finishBatch, importItem, startBatch } from './importApi';

const REASON_HE = {
  bad_topic: 'אחד הנושאים לא שייך לקורס של השאלה',
  bad_input: 'הנתונים שנשלחו לא תקינים',
  closed: 'קבוצת הייבוא כבר נסגרה',
  not_found: 'קבוצת הייבוא לא נמצאה',
  too_many: 'יותר מדי סעיפים',
  limit: 'יותר מ־3 תמונות',
  not_uploaded: 'קובץ התמונה לא עלה',
  bad_path: 'נתיב תמונה לא תקין',
};

export function explainError(error) {
  if (!error) return '';
  if (error.reason && REASON_HE[error.reason]) return REASON_HE[error.reason];
  if (error.code === '42501') return 'אין הרשאה לשמור שאלה בקורס הזה';
  if (/fetch|network|Failed to/i.test(error.message ?? '')) return 'אין חיבור לשרת';
  const m = String(error.message ?? error);
  const parts = /Parts refused: (\w+)/.exec(m);
  if (parts) return `הסעיפים לא נשמרו (${REASON_HE[parts[1]] ?? parts[1]})`;
  return m;
}

async function uploadImages(ownerId, questionId, imgs, already, partId, kind = 'body') {
  const failed = [];
  for (let i = already; i < imgs.length; i += 1) {
    const im = imgs[i];
    const file = typeof File === 'function' ? new File([im.blob], im.name, { type: im.type }) : Object.assign(im.blob, { name: im.name });
    const prep = await prepareImage(file);
    if (!prep.ok) { failed.push(`${im.name}: ${prep.reason === 'size' ? 'גדולה מדי' : 'סוג קובץ לא נתמך'}`); continue; }
    const { error } = await addQuestionImage(ownerId, questionId, { blob: prep.blob, type: prep.type, width: prep.width, height: prep.height, alt: im.alt, position: i }, partId, kind);
    if (prep.url) try { URL.revokeObjectURL(prep.url); } catch { /* ignore */ }
    if (error) failed.push(`${im.name}: ${explainError(error)}`);
  }
  return failed;
}

// items: [{ key, fileName, sha256, ref, title, payload: { question, parts }, images: [{ name, blob, type, alt }], partImages: [[...]],
//          solutionImages: [...], partSolutionImages: [[...]] }]
// → { ok, done: [{ key, questionId, existing }], failed: [{ key, title, fileName, message }], imageProblems: [{ key, title, message }] }
export async function runImport({ batchId, label, files, items, onProgress = () => {} }) {
  const out = { ok: false, done: [], failed: [], imageProblems: [], startError: null };
  const ownerId = await currentUserId();
  if (!ownerId) { out.startError = 'צריך להתחבר מחדש'; return out; }
  const st = await startBatch(batchId, label, files, items.length);
  if (st.error) { out.startError = explainError(st.error); return out; }
  if (st.data?.status && st.data.status !== 'importing') { out.startError = 'הייבוא הזה כבר הסתיים'; return out; }
  let n = 0;
  for (const it of items) {
    onProgress({ done: n, total: items.length, current: it.title });
    const parts = it.payload.parts.length ? it.payload.parts : null;
    const r = await importItem(batchId, it.sha256, it.ref, it.payload.question, parts);
    if (r.error) {
      out.failed.push({ key: it.key, title: it.title, fileName: it.fileName, message: explainError(r.error) });
    } else {
      const qid = r.data.question_id;
      out.done.push({ key: it.key, questionId: qid, existing: !!r.data.existing });
      const problems = await uploadImages(ownerId, qid, it.images ?? [], Number(r.data.images ?? 0), null);
      for (let j = 0; j < (it.partImages ?? []).length; j += 1) {
        const pid = r.data.part_ids?.[j];
        if (!pid || !it.partImages[j]?.length) continue;
        problems.push(...await uploadImages(ownerId, qid, it.partImages[j], Number(r.data.part_images?.[j] ?? 0), pid));
      }
      // images inside solutions (M19): counted apart, so a second run skips what is already there
      if (it.solutionImages?.length) {
        problems.push(...await uploadImages(ownerId, qid, it.solutionImages, Number(r.data.solution_images ?? 0), null, 'solution'));
      }
      for (let j = 0; j < (it.partSolutionImages ?? []).length; j += 1) {
        const pid = r.data.part_ids?.[j];
        if (!pid || !it.partSolutionImages[j]?.length) continue;
        problems.push(...await uploadImages(ownerId, qid, it.partSolutionImages[j], Number(r.data.part_solution_images?.[j] ?? 0), pid, 'solution'));
      }
      if (problems.length) out.imageProblems.push({ key: it.key, title: it.title, message: problems.join('; ') });
    }
    n += 1;
  }
  onProgress({ done: n, total: items.length, current: null });
  if (!out.failed.length) {
    const f = await finishBatch(batchId);
    if (f.error) out.failed.push({ key: null, title: '', fileName: '', message: `סגירת קבוצת הייבוא נכשלה: ${explainError(f.error)}` });
  }
  out.ok = !out.failed.length;
  return out;
}
