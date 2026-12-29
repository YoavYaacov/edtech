import { useEffect, useMemo, useState } from 'react';
import { Copy, Eye, EyeOff, Pencil, Type } from 'lucide-react';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import DifficultyTag from '../../components/ui/DifficultyTag';
import IconButton from '../../components/ui/IconButton';
import Select from '../../components/ui/Select';
import TextArea from '../../components/ui/TextArea';
import TextField from '../../components/ui/TextField';
import Markdown from '../../components/markdown/Markdown';
import CodeLines from '../../components/code/CodeLines';
import TopicPicker from '../questions/TopicPicker';
import { partLetter } from '../../lib/questionParts';
import { fileImport as t, questionLabels as L } from '../../i18n/he';
import styles from './fileImport.module.css';

// One question of a file: the include checkbox, what was found, and on demand the full preview and the fix panel.
export default function ImportQuestionCard({ x, file, course, rawCourse, disabled, onToggle, onEdit, onReplace }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const q = x.q && typeof x.q === 'object' ? x.q : {};
  const parts = Array.isArray(q.parts) ? q.parts : [];
  const cls = [styles.q, x.included ? styles.qOn : '', x.blocked ? styles.qBlocked : ''].join(' ');
  return (
    <li className={cls}>
      <div className={styles.qRow}>
        <label className={styles.qCheck}>
          <input type="checkbox" checked={x.included} disabled={disabled || x.blocked} onChange={(e) => onToggle(e.target.checked)}
            aria-label={t.include(x.title || x.ref)} title={x.blocked ? t.blocked : undefined} />
          <span className={styles.qTitle}>{x.title || x.ref}</span>
        </label>
        <span className={styles.qMeta}>
          {L.difficulty[q.difficulty] && <DifficultyTag value={q.difficulty} />}
          {L.questionType[q.question_type ?? 'text'] && <Badge tone="sky">{L.questionType[q.question_type ?? 'text']}</Badge>}
          {parts.length > 0 && <Badge tone="lavender">{t.parts(parts.length)}</Badge>}
          {x.dup?.kind === 'bank' && <span title={t.dupBankTip(x.dup.title)}><Badge tone="rose" icon={Copy}>{t.dupBank}</Badge></span>}
          {x.dup?.kind === 'repeat' && <span title={t.dupRepeatTip(x.dup.where)}><Badge tone="butter" icon={Copy}>{t.dupRepeat}</Badge></span>}
          {x.sameTitle && <span title={t.sameTitleTip(x.sameTitle.title)}><Badge tone="butter" icon={Type}>{t.sameTitle}</Badge></span>}
          {x.errors > 0 && <Badge tone="rose">{t.errors(x.errors)}</Badge>}
          {x.warnings > 0 && <Badge tone="peach">{t.warnings(x.warnings)}</Badge>}
        </span>
        <span className={styles.qBtns}>
          <IconButton icon={open ? EyeOff : Eye} label={open ? t.hidePreview : t.showPreview} aria-expanded={open} onClick={() => setOpen((o) => !o)} />
          <IconButton icon={Pencil} label={t.edit} disabled={disabled} aria-expanded={editing} onClick={() => { setEditing((e) => !e); setOpen(true); }} />
        </span>
      </div>

      {x.issues.length > 0 && (
        <ul className={styles.issues}>
          {x.issues.map((it, i) => <li key={i} data-level={it.level}><span className={styles.where}>{it.where}</span>{it.msg}</li>)}
        </ul>
      )}

      {editing && <FixPanel q={q} x={x} rawCourse={rawCourse} onEdit={onEdit} onReplace={onReplace} onClose={() => setEditing(false)} />}
      {open && <Preview q={q} topics={x.topicIds.map((id) => course?.ids.get(id)?.join(' / ')).filter(Boolean)} images={file.images} />}
    </li>
  );
}

function useImageUrls(images) {
  const urls = useMemo(() => {
    const m = new Map();
    if (typeof URL?.createObjectURL !== 'function') return m;
    for (const [k, v] of Object.entries(images ?? {})) if (v?.blob) m.set(k, URL.createObjectURL(v.blob));
    return m;
  }, [images]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

function Images({ list, urls }) {
  if (!Array.isArray(list) || !list.length) return null;
  return (
    <div className={styles.images}>
      {list.map((im, i) => (urls.get(im?.file)
        ? <img key={i} src={urls.get(im.file)} alt={im.alt ?? ''} />
        : <span key={i} className={styles.missing}>{t.imageMissing(im?.file ?? '')}</span>))}
    </div>
  );
}

function SolutionBlock({ hints, solution, urls }) {
  const hs = Array.isArray(hints) ? hints : [];
  const s = solution && typeof solution === 'object' ? solution : {};
  const has = s.final_answer_md || s.explanation_md || s.solution_code || (Array.isArray(s.images) && s.images.length);
  return (
    <>
      {hs.length > 0 && (
        <details className={styles.details}>
          <summary>{t.hints(hs.length)}</summary>
          <ol>{hs.map((h, i) => <li key={i}><Markdown>{h?.content_md ?? ''}</Markdown></li>)}</ol>
        </details>
      )}
      {has && (
        <details className={styles.details}>
          <summary>{t.solution}</summary>
          {s.final_answer_md && <div className={styles.solPart}><span className={styles.solLabel}>{t.finalAnswer}</span><Markdown>{s.final_answer_md}</Markdown></div>}
          {s.explanation_md && <div className={styles.solPart}><span className={styles.solLabel}>{t.explanation}</span><Markdown>{s.explanation_md}</Markdown></div>}
          {s.solution_code && <div className={styles.solPart}><span className={styles.solLabel}>{t.solutionCode}</span><pre className={styles.code} dir="ltr"><CodeLines text={s.solution_code} /></pre></div>}
          {urls && <Images list={s.images} urls={urls} />}
        </details>
      )}
    </>
  );
}

function Preview({ q, topics, images }) {
  const urls = useImageUrls(images);
  const parts = Array.isArray(q.parts) ? q.parts : [];
  return (
    <div className={styles.preview}>
      <div className={styles.topics}>
        {topics.length ? topics.map((p) => <Badge key={p} tone="mint">{p}</Badge>) : <Badge tone="neutral">{t.noTopic}</Badge>}
      </div>
      {typeof q.body_md === 'string' && <Markdown>{q.body_md}</Markdown>}
      <Images list={q.images} urls={urls} />
      {q.starter_code && (
        <div className={styles.solPart}><span className={styles.solLabel}>{t.starter}</span><pre className={styles.code} dir="ltr"><CodeLines text={q.starter_code} /></pre></div>
      )}
      {parts.length === 0 && <SolutionBlock hints={q.hints} solution={q.solution} urls={urls} />}
      {parts.length > 0 && q.hints?.length > 0 && <SolutionBlock hints={q.hints} />}
      {parts.length > 0 && (
        <ol className={styles.parts}>
          {parts.map((p, i) => (
            <li key={i} className={styles.part}>
              <span className={styles.partLetter}>{(typeof p?.label === 'string' && p.label.trim()) || partLetter(i)}</span>
              <div className={styles.partBody}>
                <Markdown>{p?.body_md ?? ''}</Markdown>
                <Images list={p?.images} urls={urls} />
                <SolutionBlock hints={p?.hints} solution={p?.solution} urls={urls} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {q.teacher_notes && (
        <details className={styles.details}><summary>{t.teacherNotes}</summary><Markdown>{q.teacher_notes}</Markdown></details>
      )}
    </div>
  );
}

function FixPanel({ q, x, rawCourse, onEdit, onReplace, onClose }) {
  const [json, setJson] = useState(() => JSON.stringify(q, null, 2));
  const [jsonErr, setJsonErr] = useState('');
  useEffect(() => { setJson(JSON.stringify(q, null, 2)); }, [q]);
  function applyJson() {
    try { const v = JSON.parse(json); setJsonErr(''); onReplace(v); } catch (e) { setJsonErr(t.fixJsonBad(e.message)); }
  }
  return (
    <div className={styles.fix}>
      <div className={styles.fixRow}>
        <TextField label={t.fixTitle} value={typeof q.title === 'string' ? q.title : ''} onChange={(e) => onEdit({ title: e.target.value })} />
        <Select label={t.fixDifficulty} value={q.difficulty ?? ''} placeholder=""
          options={Object.entries(L.difficulty).map(([value, label]) => ({ value, label }))} onChange={(e) => onEdit({ difficulty: e.target.value })} />
      </div>
      {rawCourse && (
        <div>
          <span className={styles.fieldLabel}>{t.fixTopics}</span>
          <div className={styles.pickerWrap}>
            <TopicPicker topics={rawCourse.topics} selected={x.topicIds} storageScope={`import-${x.key}`}
              onChange={(ids) => onEdit({ topic_ids: ids })} />
          </div>
        </div>
      )}
      <details className={styles.details}>
        <summary>{t.fixJson}</summary>
        <TextArea label={t.fixJson} rows={12} dir="ltr" value={json} onChange={(e) => setJson(e.target.value)} error={jsonErr || undefined} />
        <div className={styles.row}><Button variant="secondary" onClick={applyJson}>{t.fixJsonApply}</Button></div>
      </details>
      <div className={styles.row}><Button variant="ghost" onClick={onClose}>{t.fixDone}</Button></div>
    </div>
  );
}
