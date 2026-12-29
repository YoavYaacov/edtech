// A local copy of the question being edited (localStorage, this browser only), so a crash, a closed tab or a reload
// never throws away typed work. Written while there are unsaved changes, removed when they are saved or discarded.
// Images are not kept here: a file that was not uploaded cannot be stored this way.

const PREFIX = 'hevanti.questionDraft.v1:';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const draftKey = (questionId) => `${PREFIX}${questionId ?? 'new'}`;

const str = (x) => (typeof x === 'string' ? x : '');

// Only known fields, with their types: a broken or foreign value can never reach the editor.
function cleanValues(v, base) {
  if (!v || typeof v !== 'object') return null;
  const out = { ...base };
  for (const k of Object.keys(base)) {
    if (!(k in v)) continue;
    if (k === 'topic_ids') out[k] = Array.isArray(v[k]) ? v[k].filter((x) => typeof x === 'string') : base[k];
    else if (k === 'is_language_neutral') out[k] = Boolean(v[k]);
    else out[k] = str(v[k]);
  }
  return out;
}

function cleanPart(p) {
  if (!p || typeof p !== 'object' || typeof p.key !== 'string') return null;
  const hints = Array.isArray(p.hints) ? p.hints : [];
  return {
    key: p.key, id: typeof p.id === 'string' ? p.id : null, label: str(p.label), points: str(p.points), body_md: str(p.body_md),
    hints: [0, 1, 2].map((i) => str(hints[i])),
    final_answer_md: str(p.final_answer_md), explanation_md: str(p.explanation_md), solution_code: str(p.solution_code),
  };
}

const stripImages = (parts) => (parts ?? []).map(({ images, solImages, ...rest }) => rest); // eslint-disable-line no-unused-vars

export function saveDraft(key, values, parts) {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), values, parts: stripImages(parts) }));
    return true;
  } catch {
    return false; // storage full / blocked: editing goes on without a draft
  }
}

export function clearDraft(key) {
  try { localStorage.removeItem(key); } catch { /* nothing to do */ }
}

// base: the editor's empty values, used for the field list and types.
export function loadDraft(key, base) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw);
    const values = cleanValues(d?.values, base);
    if (!values || typeof d.at !== 'number' || Date.now() - d.at > MAX_AGE_MS) { clearDraft(key); return null; }
    const parts = Array.isArray(d.parts) ? d.parts.map(cleanPart).filter(Boolean) : [];
    return { at: d.at, values, parts };
  } catch {
    clearDraft(key);
    return null;
  }
}

// Is the draft different from what is on screen now (values + parts' text)?
export function draftDiffers(draft, values, parts) {
  const sig = (v, ps) => JSON.stringify([v, stripImages(ps).map(cleanPart)]);
  return sig(draft.values, draft.parts) !== sig(values, parts);
}

// The draft's parts with the images (own and solution) the editor already has for the same part (images are not in the draft).
export function restoreParts(draftParts, currentParts) {
  const cur = new Map((currentParts ?? []).map((p) => [p.key, p]));
  return draftParts.map((p) => ({ ...p, images: cur.get(p.key)?.images ?? [], solImages: cur.get(p.key)?.solImages ?? [] }));
}
