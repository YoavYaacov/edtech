import { useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import Button from '../../components/ui/Button';
import Collapsible from '../../components/ui/Collapsible';
import TextField from '../../components/ui/TextField';
import MarkdownField from '../../components/markdown/MarkdownField';
import CodeEditor from '../../components/code/CodeEditor';
import QuestionImagesEditor from './QuestionImagesEditor';
import { DragHandle, arrayMove, useDragSort } from '../../components/ui/DragSort';
import { partLetter } from '../../lib/questionParts';
import { questionEditor as t } from '../../i18n/he';
import styles from './questions.module.css';

export const MAX_PARTS = 26;
export const PART_HINTS = 3;

let seq = 0;
const newKey = () => `new-${Date.now()}-${(seq += 1)}`;
const one = (x) => (Array.isArray(x) ? x[0] : x) ?? null;
// MarkdownField and TextField report an event-like { target: { value } }; CodeEditor reports the string itself.
// Only the string may go into a part: an event object in the state crashed the whole editor (white screen) on the
// first keystroke or paste, because the dirty check serialises the parts.
const text = (eOrValue) => {
  const v = eOrValue?.target ? eOrValue.target.value : eOrValue;
  return typeof v === 'string' ? v : String(v ?? '');
};

export function emptyPart() {
  return { key: newKey(), id: null, label: '', points: '', body_md: '', hints: ['', '', ''],
    final_answer_md: '', explanation_md: '', solution_code: '', images: [], solImages: [] };
}

const imageRows = (rows) => (rows ?? []).slice().sort((a, b) => a.position - b.position).map((x) => ({ ...x, key: x.id, alt_text: x.alt_text ?? '' }));

export function partsFromRows(rows) {
  return (rows ?? []).slice().sort((a, b) => a.position - b.position).map((p) => {
    const sol = one(p.question_part_solutions);
    const hints = ['', '', ''];
    (p.question_part_hints ?? []).forEach((h) => { if (h.level >= 1 && h.level <= PART_HINTS) hints[h.level - 1] = h.content_md; });
    return {
      key: p.id, id: p.id, label: p.label ?? '', points: p.points == null ? '' : String(Number(p.points)),
      body_md: p.body_md ?? '', hints,
      final_answer_md: sol?.final_answer_md ?? '', explanation_md: sol?.explanation_md ?? '', solution_code: sol?.solution_code ?? '',
      images: imageRows(p.question_part_images),
      solImages: imageRows(p.question_part_solution_images),
    };
  });
}

// The rpc's shape. Empty hints are skipped and the rest are renumbered 1..n, so a gap never reaches the student.
export function partsToPayload(parts) {
  return parts.map((p) => ({
    id: p.id ?? null, label: p.label.trim(), body_md: p.body_md,
    points: p.points === '' ? null : Number(p.points),
    hints: p.hints.map((h) => h.trim() ? h : null).filter(Boolean).map((content_md, i) => ({ level: i + 1, content_md })),
    solution: { solution_code: p.solution_code, explanation_md: p.explanation_md, final_answer_md: p.final_answer_md },
  }));
}

// A part's images are saved apart from the rest of the part (upload + one call per image), so they have their own check.
const imageSig = (list) => JSON.stringify((list ?? []).filter((x) => !x.removed).map((x) => [x.key, x.alt_text ?? '']));
// field: 'images' (the part's own) or 'solImages' (inside the part's solution, M19)
export function partImagesDirty(parts, savedParts, field = 'images') {
  const before = new Map(savedParts.map((p) => [p.key, imageSig(p[field])]));
  return parts.some((p) => imageSig(p[field]) !== (before.get(p.key) ?? '[]'));
}
export const savedAltFor = (savedParts, key, field = 'images') => Object.fromEntries(
  (savedParts.find((p) => p.key === key)?.[field] ?? []).filter((x) => x.id).map((x) => [x.id, x.alt_text ?? '']));

export function partsInvalid(parts) {
  return parts.some((p) => p.points !== '' && !(Number(p.points) >= 0 && Number(p.points) <= 1000));
}

const hasSecrets = (p) => p.hints.some((h) => h.trim()) || p.final_answer_md.trim() || p.explanation_md.trim() || p.solution_code.trim()
  || (p.solImages ?? []).some((x) => !x.removed);

// The parts of one question (UX_DECISIONS §1.16): each part is solved on its own, with its own hints, final answer and
// solution. The question's text above stays the shared stem. Order: drag by the three-bar handle only.
export default function PartsEditor({ parts, onChange, hasCode, language, imagesOn = false, solutionImagesOn = false }) {
  const [said, setSaid] = useState('');
  const sort = useDragSort((_, from, to) => {
    onChange(arrayMove(parts, from, to));
    setSaid(t.partMoved(to + 1, parts.length));
  });
  const update = (i, patch) => onChange(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const setHint = (i, h, value) => update(i, { hints: parts[i].hints.map((x, k) => (k === h ? value : x)) });

  return (
    <div className={styles.parts}>
      {parts.length > 0 && (
        <ol className={styles.partList} aria-label={t.sectionParts}>
          {parts.map((p, i) => {
            const name = p.label.trim() || partLetter(i);
            const it = sort.item('', i);
            const pointsBad = p.points !== '' && !(Number(p.points) >= 0 && Number(p.points) <= 1000);
            return (
              <li key={p.key} ref={it.ref} data-sort={it['data-sort']} style={it.style} className={styles.partCard}
                data-image-scope={imagesOn ? p.key : undefined}>
                <div className={styles.partTop}>
                  <DragHandle sort={sort} index={i} count={parts.length} label={t.partN(name)} />
                  <span className={styles.partChip}>{t.partN(name)}</span>
                  <TextField className={styles.partLabelField} label={t.partLabel} placeholder={partLetter(i)}
                    value={p.label} maxLength={20} onChange={(e) => update(i, { label: e.target.value })} />
                  <TextField className={styles.partPointsField} label={t.partPoints} type="number" inputMode="decimal" dir="ltr"
                    min={0} max={1000} step="0.5" value={p.points} error={pointsBad ? t.partPointsInvalid : undefined}
                    onChange={(e) => update(i, { points: e.target.value })} />
                  <IconButton icon={Trash2} variant="danger" label={t.removePart(name)} className={styles.partRemove}
                    onClick={() => { onChange(parts.filter((_, j) => j !== i)); setSaid(t.partRemoved(name)); }} />
                </div>
                <MarkdownField previewFirst autoGrow maxRows={20} label={t.partBody} rows={2}
                  value={p.body_md} onChange={(e) => update(i, { body_md: text(e) })} />
                {imagesOn && (
                  <QuestionImagesEditor compact scope={p.key} items={p.images ?? []} addLabel={t.partImagesAdd(t.partN(name))}
                    onChange={(list) => update(i, { images: list })} />
                )}
                <Collapsible variant="plain" defaultOpen={false}
                  title={<><Lock size={15} aria-hidden="true" /> {t.partSecrets}</>}
                  meta={hasSecrets(p) ? t.partSecretsFilled : undefined}>
                  <div className={styles.partSecrets}>
                    <div className={styles.grid3}>
                      {p.hints.map((h, k) => (
                        <MarkdownField key={k} previewFirst variant="compact" autoGrow maxRows={10} rows={2}
                          label={t.partHintN(k + 1)} value={h} onChange={(e) => setHint(i, k, text(e))} />
                      ))}
                    </div>
                    <MarkdownField previewFirst variant="full" autoGrow maxRows={12} rows={2} label={t.finalAnswer}
                      value={p.final_answer_md} onChange={(e) => update(i, { final_answer_md: text(e) })} />
                    {hasCode && (
                      <div className={styles.codeField}>
                        <span className={styles.fieldLabel}>{t.solutionCode}</span>
                        <CodeEditor value={p.solution_code} onChange={(v) => update(i, { solution_code: text(v) })}
                          language={language} label={`${t.solutionCode} · ${t.partN(name)}`} minHeight="100px" />
                      </div>
                    )}
                    <div className={styles.solutionArea} data-image-scope={solutionImagesOn ? `${p.key}:sol` : undefined}>
                      <MarkdownField previewFirst autoGrow maxRows={20} rows={2} label={t.explanation}
                        value={p.explanation_md} onChange={(e) => update(i, { explanation_md: text(e) })} />
                      {solutionImagesOn && (
                        <QuestionImagesEditor compact scope={`${p.key}:sol`} items={p.solImages ?? []} testId="part-solution-images"
                          addLabel={t.solutionImagesAddPart(t.partN(name))} onChange={(list) => update(i, { solImages: list })} />
                      )}
                    </div>
                  </div>
                </Collapsible>
              </li>
            );
          })}
        </ol>
      )}
      {parts.length < MAX_PARTS && (
        <div>
          <Button type="button" variant="secondary" icon={Plus}
            onClick={() => { onChange([...parts, emptyPart()]); setSaid(t.partAdded(partLetter(parts.length))); }}>
            {t.addPart}
          </Button>
        </div>
      )}
      <span className="visually-hidden" role="status">{said}</span>
    </div>
  );
}
