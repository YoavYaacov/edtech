import { useEffect, useRef, useState } from 'react';
import { Check, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Collapsible from '../../components/ui/Collapsible';
import { LoadingState } from '../../components/ui/States';
import CodeEditor from '../../components/code/CodeEditor';
import CodeLines from '../../components/code/CodeLines';
import MarkdownField from '../../components/markdown/MarkdownField';
import { deleteQuestionVariant, fetchQuestionVariants, recordAiVariantAction, requestQuestionVariantProposal, saveQuestionVariant } from './questionsApi';
import { languages as names, variants as t } from '../../i18n/he';
import styles from './questions.module.css';
import Notice from '../../components/ui/Notice';

const hintOf = (hints, level) => (Array.isArray(hints) ? hints.find((h) => h.level === level)?.content_md ?? '' : '');

// COPY-ON-CREATE: a NEW variant starts as a full copy of the (saved) base, so the teacher only changes the differences.
// An EXISTING variant opens as stored (null body/hints = "inherit from base" are shown as the current base text).
// Later edits of the base never overwrite a variant: the copy is saved as the variant's own content.
// proposal (optional): an AI draft {runId, proposal}. It only pre-fills the form; NOTHING is saved until the teacher presses Save.
function VariantForm({ questionId, language, existing, base, baseLanguage, proposal, onSaved, onCancel }) {
  const initial = () => {
    if (!proposal) return null;
    const p = proposal.proposal;
    const h = (n) => p.hints[n]?.content_md ?? '';
    return { body_md: p.body_md, starter_code: p.starter_code, solution_code: p.solution_code, explanation_md: p.explanation_md, hint1: h(0), hint2: h(1) };
  };
  const initialRef = useRef(initial());
  const extraHint3 = proposal?.proposal.hints[2]?.content_md ?? '';
  const [v, setV] = useState(() => initialRef.current ?? ({
    body_md: existing ? (existing.body_md ?? base.body_md) : base.body_md,
    starter_code: existing ? existing.starter_code : base.starter_code,
    solution_code: existing ? existing.solution_code : base.solution_code,
    explanation_md: existing ? existing.explanation_md : base.explanation_md,
    hint1: existing ? (existing.hints ? hintOf(existing.hints, 1) : base.hint1) : base.hint1,
    hint2: existing ? (existing.hints ? hintOf(existing.hints, 2) : base.hint2) : base.hint2,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));

  async function save() {
    setBusy(true); setError('');
    const hints = [];
    if (v.hint1.trim()) hints.push({ level: 1, content_md: v.hint1 });
    if (v.hint2.trim()) hints.push({ level: hints.length + 1, content_md: v.hint2 });
    if (extraHint3.trim() && hints.length === 2) hints.push({ level: 3, content_md: extraHint3 }); // the form edits two hints; a third AI hint is kept as proposed
    const edited = proposal ? Object.keys(initialRef.current).some((k) => initialRef.current[k] !== v[k]) : false;
    const { error: err } = await saveQuestionVariant(questionId, {
      language, body_md: v.body_md, starter_code: v.starter_code, solution_code: v.solution_code,
      explanation_md: v.explanation_md, hints: hints.length ? hints : null,
      origin: proposal ? (edited ? 'ai_proposed_edited' : 'ai_proposed')
        : existing?.origin === 'ai_proposed' ? 'ai_proposed_edited' : existing?.origin ?? 'manual',
    });
    setBusy(false);
    if (err) return setError(t.saveError);   // proposal stays on screen, nothing was saved
    if (proposal) recordAiVariantAction(proposal.runId, edited ? 'saved_edited' : 'saved');
    onSaved(Boolean(proposal));
  }

  return (
    <div className={styles.variantForm}>
      {proposal && (
        <div className={styles.aiProposal}>
          <p className={styles.aiTitle}><Sparkles size={16} aria-hidden="true" /> {t.ai.proposalTitle(names[baseLanguage] ?? baseLanguage, names[language] ?? language)}</p>
          <p className={styles.copyNote} role="note">{t.ai.proposalNote}</p>
          {proposal.proposal.warnings.length > 0 && (
            <div className={styles.aiWarnings} role="note">
              <strong>{t.ai.warnings}</strong>
              <ul>{proposal.proposal.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          {proposal.proposal.confidence != null && <p className={styles.muted}>{t.ai.confidence(Math.round(proposal.proposal.confidence * 100))}</p>}
          <details className={styles.baseCompare}>
            <summary>{t.ai.baseToggle(names[baseLanguage] ?? baseLanguage)}</summary>
            <p className={styles.fieldLabel}>{t.ai.baseBody}</p><pre>{base.body_md}</pre>
            <p className={styles.fieldLabel}>{t.ai.baseStarter}</p><pre dir="ltr"><CodeLines text={base.starter_code} /></pre>
            <p className={styles.fieldLabel}>{t.ai.baseSolution}</p><pre dir="ltr"><CodeLines text={base.solution_code} /></pre>
          </details>
        </div>
      )}
      {!existing && !proposal && <p className={styles.copyNote} role="note">{t.copiedFromBase(names[baseLanguage] ?? baseLanguage, names[language] ?? language)}</p>}
      <MarkdownField previewFirst autoGrow maxRows={28} label={t.body} rows={2} value={v.body_md} onChange={set('body_md')} />
      <div className={styles.codeField}>
        <span className={styles.fieldLabel}>{t.starter}</span>
        <CodeEditor value={v.starter_code} onChange={set('starter_code')} language={language} label={t.starter} minHeight="120px" />
      </div>
      <div className={styles.codeField}>
        <span className={styles.fieldLabel}>{t.solution}</span>
        <CodeEditor value={v.solution_code} onChange={set('solution_code')} language={language} label={t.solution} />
      </div>
      <MarkdownField previewFirst autoGrow maxRows={28} label={t.explanation} rows={2} value={v.explanation_md} onChange={set('explanation_md')} />
      <div className={styles.grid2}>
        <MarkdownField previewFirst variant="compact" autoGrow maxRows={12} label={t.hint1} rows={2} value={v.hint1} onChange={set('hint1')} />
        <MarkdownField previewFirst variant="compact" autoGrow maxRows={12} label={t.hint2} rows={2} value={v.hint2} onChange={set('hint2')} />
      </div>
      {error && <p className={styles.saveError} role="alert">{error}</p>}
      <div className={styles.variantActions}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>{proposal ? t.ai.discard : t.cancel}</Button>
        <Button icon={Check} loading={busy} onClick={save}>{busy ? t.saving : t.save}</Button>
      </div>
    </div>
  );
}

// Manual variants of a saved question, one row per OTHER language of the course.
// baseLanguage: the language the base question is written in.
export default function VariantsPanel({ questionId, languages, baseLanguage, base, onChanged, focusLanguage, suggestLanguage }) {
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(focusLanguage ?? null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  // AI proposal flow: {lang, phase:'loading'} | {lang, phase:'error', errorType} | {lang, phase:'ready', runId, proposal}
  const [ai, setAi] = useState(null);
  const askToken = useRef(0);

  async function load() {
    const { data, error: err } = await fetchQuestionVariants(questionId);
    if (err) setError(t.saveError); else setRows(data ?? []);
    onChanged?.(data ?? []);
  }
  useEffect(() => { load(); }, [questionId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focusLanguage) setEditing(focusLanguage); }, [focusLanguage]);

  // "?suggest=<lang>" (from an assignment's blocker list): bring the AI button into view and focus it. It NEVER auto-runs.
  useEffect(() => {
    if (!suggestLanguage || rows === null) return;
    const el = document.querySelector(`[data-ai-lang="${suggestLanguage}"]`);
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus?.();
  }, [suggestLanguage, rows]);

  const others = languages.filter((l) => l !== baseLanguage);
  if (others.length === 0) return null;

  async function askAi(lang) {
    if (ai?.phase === 'loading') return;           // double-click guard: one request at a time
    setMessage(''); setError('');
    const token = ++askToken.current;
    setAi({ lang, phase: 'loading' });
    const r = await requestQuestionVariantProposal(questionId, lang);
    if (token !== askToken.current) return;        // cancelled meanwhile: the result is dropped, nothing is used
    if (!r.ok) return setAi({ lang, phase: 'error', errorType: r.errorType });
    setAi({ lang, phase: 'ready', runId: r.runId, proposal: r.proposal });
    setEditing(lang);
  }
  function cancelAi() { askToken.current += 1; setAi(null); }
  function discardAi(lang) {
    if (ai?.phase === 'ready' && ai.lang === lang) recordAiVariantAction(ai.runId, 'discarded');
    setAi(null); setEditing(null);
  }

  async function remove(row) {
    setError('');
    const { error: err } = await deleteQuestionVariant(row.id);
    if (err) return setError(t.deleteError);
    setEditing(null);
    load();
  }

  return (
    <Collapsible title={t.title} headingLevel={2} tone="sky" className={styles.panelCollapsibleEditor}
      storageKey={`variants:${questionId}`} defaultOpen forceOpen={editing != null}>
      <p className={styles.muted}>{t.explain}</p>
      <p className={styles.baseLine}>
        <span>{t.base}:</span> <Badge tone="sky">{names[baseLanguage] ?? baseLanguage}</Badge>
        {others.map((l) => (rows ?? []).some((r) => r.programming_language === l)
          ? <Badge key={l} tone="mint">{t.coverageBadge(names[l] ?? l, true)}</Badge>
          : <Badge key={l} tone="butter">{t.coverageBadge(names[l] ?? l, false)}</Badge>)}
      </p>
      {rows === null ? <LoadingState /> : (
        <ul className={styles.variantList}>
          {others.map((lang) => {
            const row = rows.find((r) => r.programming_language === lang);
            return (
              <li key={lang} className={styles.variantRow}>
                <div className={styles.variantHead}>
                  <strong>{names[lang] ?? lang}</strong>
                  <Badge tone={row ? 'mint' : 'butter'}>{row ? t.has : t.missing}</Badge>
                  <span className={styles.variantBtns}>
                    {editing !== lang && (
                      <Button variant="secondary" icon={row ? Pencil : Plus} onClick={() => { setMessage(''); setAi(null); setEditing(lang); }}>
                        {row ? t.edit : t.create}
                      </Button>
                    )}
                    {!row && editing !== lang && (
                      <Button variant="secondary" icon={Sparkles} data-ai-lang={lang} onClick={() => askAi(lang)} disabled={ai?.phase === 'loading'}
                        title={t.ai.buttonHint}>
                        {t.ai.button(names[lang] ?? lang)}
                      </Button>
                    )}
                    {row && editing !== lang && (
                      <Button variant="dangerGhost" icon={Trash2} onClick={() => remove(row)}>{t.delete}</Button>
                    )}
                  </span>
                </div>
                {ai?.lang === lang && ai.phase === 'loading' && (
                  <div className={styles.aiLoading}>
                    <LoadingState label={t.ai.loading(names[lang] ?? lang)} />
                    <Button variant="ghost" onClick={cancelAi}>{t.ai.cancelLoading}</Button>
                  </div>
                )}
                {ai?.lang === lang && ai.phase === 'error' && (
                  <p className={styles.saveError} role="alert">
                    {t.ai.errors[ai.errorType] ?? t.ai.errors.default} {t.ai.manualInstead}: “{t.create}”.
                  </p>
                )}
                {editing === lang && (
                  <VariantForm key={ai?.phase === 'ready' && ai.lang === lang ? `ai-${ai.runId ?? 'x'}` : 'manual'}
                    questionId={questionId} language={lang} existing={row} base={base} baseLanguage={baseLanguage}
                    proposal={ai?.phase === 'ready' && ai.lang === lang ? ai : null}
                    onCancel={() => (ai?.phase === 'ready' && ai.lang === lang ? discardAi(lang) : setEditing(null))}
                    onSaved={(fromAi) => { setAi(null); setEditing(null); setMessage(fromAi ? t.ai.saved : t.saved); load(); }} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {message && <Notice tone="success" autoHideMs={6000}>{message}</Notice>}
      {error && <p className={styles.saveError} role="alert">{error}</p>}
    </Collapsible>
  );
}
