import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import BackLink from '../../components/ui/BackLink';
import { EyeOff, Lock, RotateCcw, Save, Undo2 } from 'lucide-react';
import Notice from '../../components/ui/Notice';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import TextField from '../../components/ui/TextField';
import Select from '../../components/ui/Select';
import { ErrorState, LoadingState } from '../../components/ui/States';
import CodeEditor from '../../components/code/CodeEditor';
import MarkdownField from '../../components/markdown/MarkdownField';
import TopicPicker from './TopicPicker';
import { courseHasCodeQuestions, fetchQuestion, fetchQuestionParts, probeFinalAnswerField, probeQuestionParts, saveQuestion, saveQuestionParts } from './questionsApi';
import PartsEditor, { partImagesDirty, partsFromRows, partsInvalid, partsToPayload, savedAltFor } from './PartsEditor';
import VariantsPanel from './VariantsPanel';
import QuestionImagesEditor from './QuestionImagesEditor';
import { applyImageChanges, fetchQuestionImages, fetchQuestionSolutionImages, probeQuestionImages, probeSolutionImages, removeUnusedImageFiles } from './questionImagesApi';
import SourceCard from './SourceCard';
import SplitPartsOffer from './SplitPartsOffer';
import { courseLanguageList, fetchCourses, fetchTopics } from '../content/contentApi';
import { showsProgrammingLanguage } from '../content/courseKind';
import { useUnsavedGuard } from '../../lib/useUnsavedGuard';
import { clearDraft, draftDiffers, draftKey, loadDraft, restoreParts, saveDraft } from '../../lib/questionDraft';
import { useAsync } from '../../lib/useAsync';
import { common, errors, flash, languages, nav, questionEditor as t, questionImages as it, questionLabels as L, variants as vt } from '../../i18n/he';
import styles from './questions.module.css';

const toOptions = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));
const one = (x) => (Array.isArray(x) ? x[0] : x) ?? null; // 1:1 embeds may come back as object or array
const NO_PARTS = []; // "parts not loaded from the server" (new question / no parts table), told apart from a real empty list
const draftTime = (at) => new Date(at).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

const EMPTY = {
  title: '', course_id: '', question_type: 'code', programming_language: '', is_language_neutral: false, difficulty: 'intermediate',
  status: 'draft', source_type: 'original', source_year: '', source_exam: '', tags: '',
  body_md: '', starter_code: '', topic_ids: [], hint1: '', hint2: '', hint3: '',
  solution_code: '', explanation_md: '', final_answer_md: '', teacher_notes: '',
};

function fromRow(q) {
  const hints = q.question_hints ?? [];
  const sol = one(q.question_solutions);
  return {
    title: q.title, course_id: q.course_id, question_type: q.question_type,
    programming_language: q.programming_language ?? '', is_language_neutral: Boolean(q.is_language_neutral), difficulty: q.difficulty, status: q.status,
    source_type: q.source_type, source_year: q.source_year ? String(q.source_year) : '', source_exam: q.source_exam,
    tags: (q.tags ?? []).join(', '), body_md: q.body_md, starter_code: q.starter_code,
    topic_ids: (q.question_topics ?? []).map((x) => x.topic_id),
    hint1: hints.find((h) => h.level === 1)?.content_md ?? '',
    hint2: hints.find((h) => h.level === 2)?.content_md ?? '',
    hint3: hints.find((h) => h.level === 3)?.content_md ?? '',
    solution_code: sol?.solution_code ?? '', explanation_md: sol?.explanation_md ?? '', final_answer_md: sol?.final_answer_md ?? '',
    teacher_notes: one(q.question_teacher_notes)?.notes_md ?? '',
  };
}

function toPayload(id, v, withFinalAnswer = false) {
  return {
    id: id ?? null, course_id: v.course_id, title: v.title.trim(), body_md: v.body_md,
    question_type: v.question_type, programming_language: v.is_language_neutral ? null : (v.programming_language || null),
    is_language_neutral: v.is_language_neutral,
    starter_code: v.question_type === 'text' ? '' : v.starter_code,
    difficulty: v.difficulty, status: v.status, source_type: v.source_type,
    source_year: v.source_year ? Number(v.source_year) : null, source_exam: v.source_exam.trim(),
    tags: v.tags.split(',').map((x) => x.trim()).filter(Boolean),
    topic_ids: v.topic_ids,
    // all three levels go back, so a third hint (259 questions have one) is never dropped by a save
    hints: [{ level: 1, content_md: v.hint1 }, { level: 2, content_md: v.hint2 }, { level: 3, content_md: v.hint3 ?? '' }],
    // the key is sent only when the field exists in this database (and was shown), so an old backend is never given something it ignores silently
    solution: { solution_code: v.solution_code, explanation_md: v.explanation_md, ...(withFinalAnswer ? { final_answer_md: v.final_answer_md } : {}) },
    teacher_notes: v.teacher_notes,
  };
}

export default function QuestionEditorPage() {
  const { questionId } = useParams();
  const isNew = !questionId;
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  // Filters of the bank page we came from, so we return to the same view.
  const bankPath = `/teacher/questions${location.state?.bankSearch ?? ''}`;

  const coursesQ = useAsync(() => fetchCourses(), []);
  const finalAnswerQ = useAsync(() => probeFinalAnswerField(), []);
  // images (M7): shown only when the database has them; loaded once per question
  const imagesOnQ = useAsync(() => probeQuestionImages(), []);
  const imagesQ = useAsync(() => (isNew || imagesOnQ.data !== true ? Promise.resolve({ data: [], error: null }) : fetchQuestionImages(questionId)),
    [questionId, imagesOnQ.data]);
  const [images, setImages] = useState([]);
  const [savedImages, setSavedImages] = useState([]);
  useEffect(() => {
    if (imagesQ.status !== 'ready') return;
    const list = (imagesQ.data ?? []).map((x) => ({ ...x, key: x.id }));
    setImages(list); setSavedImages(list);
  }, [imagesQ.status, imagesQ.data]);
  // images inside solutions (M19): the same, for the question's solution and each part's solution
  const solImagesOnQ = useAsync(() => probeSolutionImages(), []);
  const solOn = solImagesOnQ.data === true;
  const solImagesQ = useAsync(() => (isNew || !solOn ? Promise.resolve({ data: [], error: null }) : fetchQuestionSolutionImages(questionId)),
    [questionId, solOn]);
  const [solImages, setSolImages] = useState([]);
  const [savedSolImages, setSavedSolImages] = useState([]);
  useEffect(() => {
    if (solImagesQ.status !== 'ready') return;
    const list = (solImagesQ.data ?? []).map((x) => ({ ...x, key: x.id }));
    setSolImages(list); setSavedSolImages(list);
  }, [solImagesQ.status, solImagesQ.data]);
  // multi-part questions (M8): shown only when the database has them
  const partsOnQ = useAsync(() => probeQuestionParts(), []);
  const partsQ = useAsync(async () => {
    if (isNew || partsOnQ.data !== true) return { data: NO_PARTS, error: null };
    const withSol = (await probeSolutionImages()).data === true; // its own check, so the parts load once, already complete
    return fetchQuestionParts(questionId, withSol);
  }, [questionId, partsOnQ.data]);
  const [parts, setParts] = useState([]);
  const [savedParts, setSavedParts] = useState([]);
  useEffect(() => {
    if (partsQ.status !== 'ready') return;
    const list = partsFromRows(partsQ.data);
    setParts(list); setSavedParts(list);
  }, [partsQ.status, partsQ.data]);
  const questionQ = useAsync(
    () => (isNew ? Promise.resolve({ data: null, error: null }) : fetchQuestion(questionId)), [questionId]);

  const [values, setValues] = useState(null);
  const [saved, setSaved] = useState(null); // snapshot for dirty check
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [splitUndo, setSplitUndo] = useState(null); // the text before a split, until Save

  // Initialize the form once data is ready.
  useEffect(() => {
    if (coursesQ.status !== 'ready' || questionQ.status !== 'ready') return;
    if (isNew) {
      const active = coursesQ.data.filter((c) => !c.is_archived);
      const pre = active.find((c) => c.id === search.get('course')) ?? active[0];
      const init = { ...EMPTY, course_id: pre?.id ?? '', programming_language: pre?.programming_language ?? '' };
      setValues(init); setSaved(init);
    } else if (questionQ.data) {
      const init = fromRow(questionQ.data);
      setValues(init); setSaved(init);
    }
  }, [coursesQ.status, questionQ.status, questionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const topicsQ = useAsync(
    () => (values?.course_id ? fetchTopics(values.course_id) : Promise.resolve({ data: [], error: null })),
    [values?.course_id]);

  // Fails open: while loading, or if the check fails, the field stays visible (only a data-proven non-programming course hides it).
  const codeUsageQ = useAsync(() => courseHasCodeQuestions(values?.course_id), [values?.course_id]);

  const imageSig = (list) => JSON.stringify(list.filter((x) => !x.removed).map((x) => [x.key, x.alt_text ?? '']));
  const imagesDirty = imageSig(images) !== imageSig(savedImages);
  const partsDirty = JSON.stringify(partsToPayload(parts)) !== JSON.stringify(partsToPayload(savedParts));
  const solImagesDirty = imageSig(solImages) !== imageSig(savedSolImages);
  const partImgDirty = partImagesDirty(parts, savedParts) || partImagesDirty(parts, savedParts, 'solImages');
  const dirty = useMemo(() => values && saved && (JSON.stringify(values) !== JSON.stringify(saved) || imagesDirty || solImagesDirty || partsDirty || partImgDirty),
    [values, saved, imagesDirty, solImagesDirty, partsDirty, partImgDirty]);

  const unsavedGuard = useUnsavedGuard(!!dirty);

  // Local draft (lib/questionDraft): unsaved work is kept in this browser while editing, so a crash or a closed tab loses
  // nothing; opening the question again offers it back. Checked once, after the question and its parts are loaded.
  const dKey = draftKey(questionId);
  const [draft, setDraft] = useState(null); // a draft waiting for "restore" or "discard"
  const [draftChecked, setDraftChecked] = useState(false);
  const partsReady = partsOnQ.status !== 'loading' && partsQ.status === 'ready'
    && (isNew || partsOnQ.data !== true || partsQ.data !== NO_PARTS);
  useEffect(() => {
    if (draftChecked || !values || !saved || !partsReady) return;
    setDraftChecked(true);
    const d = loadDraft(dKey, EMPTY);
    if (d && draftDiffers(d, saved, partsFromRows(partsQ.data))) setDraft(d);
    else if (d) clearDraft(dKey);
  }, [draftChecked, values, saved, partsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!draftChecked || draft || !values) return;
    if (dirty) saveDraft(dKey, values, parts);
    else clearDraft(dKey);
  }, [draftChecked, draft, dirty, values, parts, dKey]);

  if (coursesQ.status === 'loading' || questionQ.status === 'loading' || (!values && questionQ.data !== null)) {
    return <LoadingState />;
  }
  if (coursesQ.status === 'error' || questionQ.status === 'error') {
    return <ErrorState message={errors.generic} onRetry={() => { coursesQ.reload(); questionQ.reload(); }} />;
  }
  if (!isNew && !questionQ.data) {
    return <ErrorState message={t.notFound}><Link to="/teacher/questions">{nav.questionBank}</Link></ErrorState>;
  }
  if (!values) return <LoadingState />;

  function restoreDraft() {
    setNotice('');
    setValues(draft.values);
    setParts(restoreParts(draft.parts, parts));
    setDraft(null);
  }
  function discardDraft() {
    clearDraft(dKey);
    setDraft(null);
  }

  const set = (key) => (eOrValue) => {
    const value = eOrValue?.target ? eOrValue.target.value : eOrValue;
    setNotice('');
    setValues((v) => ({ ...v, [key]: value }));
  };

  function changeCourse(e) {
    const course = coursesQ.data.find((c) => c.id === e.target.value);
    setNotice('');
    setValues((v) => ({
      ...v, course_id: e.target.value, topic_ids: [],
      programming_language: v.programming_language || course?.programming_language || '',
    }));
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!values.title.trim()) return setError(t.titleRequired);
    if (!values.course_id) return setError(t.courseRequired);
    const year = values.source_year ? Number(values.source_year) : null;
    if (year !== null && !(Number.isInteger(year) && year >= 1990 && year <= 2100)) return setError(t.yearInvalid);
    if (partsInvalid(parts)) return setError(t.partPointsInvalid);

    setBusy(true); setError('');
    const { data: id, error: err } = await saveQuestion(toPayload(questionId, values, finalAnswerQ.data === true));
    setBusy(false);
    if (err) return setError(t.saveError);
    if (!id) return setError(t.saveError);
    if (imagesDirty) {
      setBusy(true);
      const { failed } = await applyImageChanges(questionId ?? id, images,
        Object.fromEntries(savedImages.map((x) => [x.id, x.alt_text ?? ''])));
      setBusy(false);
      if (failed) {
        // the question is saved; stay here with the server's current images so nothing is lost silently
        setSaved(values);
        if (isNew) { clearDraft(dKey); navigate(`/teacher/questions/${id}`, { replace: true, state: location.state }); }
        else imagesQ.reload();
        return setError(it.partFailed);
      }
    }
    if (solImagesDirty) {
      setBusy(true);
      const { failed } = await applyImageChanges(questionId ?? id, solImages,
        Object.fromEntries(savedSolImages.map((x) => [x.id, x.alt_text ?? ''])), null, 'solution');
      setBusy(false);
      if (failed) {
        setSaved(values); setSavedImages(images);
        if (isNew) { clearDraft(dKey); navigate(`/teacher/questions/${id}`, { replace: true, state: location.state }); }
        else solImagesQ.reload();
        return setError(t.solutionImagesFailed);
      }
    }
    let partsForImages = parts;
    if (partsDirty) {
      setBusy(true);
      const { data: res, error: perr } = await saveQuestionParts(questionId ?? id, partsToPayload(parts));
      setBusy(false);
      if (perr) {
        // the question is saved; the parts stay on screen as typed so nothing is lost
        setSaved(values); setSavedImages(images); setSavedSolImages(solImages);
        if (isNew) { clearDraft(dKey); navigate(`/teacher/questions/${id}`, { replace: true, state: location.state }); }
        return setError(t.partsSaveError);
      }
      await removeUnusedImageFiles(res?.removed_images);
      const ids = res?.ids ?? [];
      const withIds = parts.map((p, i) => ({ ...p, id: ids[i] ?? p.id }));
      setParts(withIds);
      // the parts' text is saved; their images (below) are compared against what was saved before
      setSavedParts(withIds.map((p) => {
        const before = savedParts.find((x) => x.key === p.key);
        return { ...p, images: before?.images ?? [], solImages: before?.solImages ?? [] };
      }));
      partsForImages = withIds;
    }
    if (partImgDirty) {
      setBusy(true);
      let failed = 0;
      for (const p of partsForImages) {
        if (!p.id) continue;
        const r = await applyImageChanges(questionId ?? id, p.images ?? [], savedAltFor(savedParts, p.key), p.id);
        failed += r.failed;
        if (solOn) {
          const r2 = await applyImageChanges(questionId ?? id, p.solImages ?? [], savedAltFor(savedParts, p.key, 'solImages'), p.id, 'solution');
          failed += r2.failed;
        }
      }
      setBusy(false);
      if (failed) {
        setSaved(values); setSavedImages(images); setSavedSolImages(solImages);
        if (isNew) { clearDraft(dKey); navigate(`/teacher/questions/${id}`, { replace: true, state: location.state }); }
        else partsQ.reload();
        return setError(t.partImagesFailed);
      }
    }
    // Saving ends the task (decision 22): back to the bank with a success message.
    clearDraft(dKey);
    setSaved(values); setSavedImages(images); setSavedSolImages(solImages);
    navigate(bankPath, { replace: true, state: { flash: isNew ? flash.questionCreated : flash.questionUpdated } });
  }

  const courseOptions = coursesQ.data
    .filter((c) => !c.is_archived || c.id === values.course_id)
    .map((c) => ({ value: c.id, label: c.title }));
  const hasCode = values.question_type !== 'text';
  // A question with parts keeps its hints and solution per part (publish ignores the question-level ones); they stay saved, just not shown.
  const withParts = parts.length > 0;
  const course = coursesQ.data.find((c) => c.id === values.course_id);
  const courseLangs = courseLanguageList(course);
  const multi = courseLangs.length > 1;
  // A question without a language counts as the course's primary language (legacy "unclassified").
  const baseLanguage = values.programming_language || course?.programming_language || '';
  const lang = baseLanguage || 'java';
  const showLanguage = showsProgrammingLanguage(course, {
    hasCodeQuestions: codeUsageQ.status === 'ready' ? Boolean(codeUsageQ.data) : true,
    questionLanguage: values.programming_language, neutral: values.is_language_neutral,
  });

  return (
    <form onSubmit={handleSave} noValidate className={styles.editor}>
      <BackLink to={bankPath} className={styles.backLink}>{nav.questionBank}</BackLink>
      <PageHeader title={isNew ? t.newTitle : values.title || t.editTitle} />
      {draft && (
        <Notice tone="warning" data-testid="draft-notice" action={(
          <span className={styles.draftActions}>
            <Button type="button" variant="secondary" icon={RotateCcw} onClick={restoreDraft}>{t.draftRestore}</Button>
            <Button type="button" variant="ghost" onClick={discardDraft}>{t.draftDiscard}</Button>
          </span>
        )}>{t.draftFound(draftTime(draft.at))}</Notice>
      )}

      {!isNew && <SourceCard questionId={questionId} />}

      {multi && !values.is_language_neutral && (
        isNew
          ? <p className={styles.muted}>{vt.saveFirst}</p>
          : <VariantsPanel questionId={questionId} languages={courseLangs} baseLanguage={baseLanguage}
              base={{ body_md: saved.body_md, starter_code: saved.starter_code, solution_code: saved.solution_code,
                explanation_md: saved.explanation_md, hint1: saved.hint1, hint2: saved.hint2 }}
              focusLanguage={search.get('variant')} suggestLanguage={search.get('suggest')} />
      )}

      <section className={styles.panel} aria-labelledby="sec-details">
        <h2 id="sec-details" className={styles.panelTitle}>{t.sectionDetails}</h2>
        <TextField label={t.titleLabel} value={values.title} onChange={set('title')} maxLength={300} required />
        <div className={styles.grid3}>
          <Select label={t.course} value={values.course_id} onChange={changeCourse} options={courseOptions}
            placeholder={values.course_id ? undefined : '—'} hint={isNew ? undefined : t.courseChangeNote} />
          <Select label={t.type} value={values.question_type} onChange={set('question_type')} options={toOptions(L.questionType)} />
          {showLanguage && (
            <Select label={t.language} value={values.is_language_neutral ? '' : values.programming_language} onChange={set('programming_language')}
              disabled={values.is_language_neutral} options={toOptions(languages)} placeholder={common.none} />
          )}
          <Select label={t.difficulty} value={values.difficulty} onChange={set('difficulty')} options={toOptions(L.difficulty)} />
          <Select label={t.status} value={values.status} onChange={set('status')} options={toOptions(L.status)} />
          <Select label={t.source} value={values.source_type} onChange={set('source_type')} options={toOptions(L.sourceType)} />
          <TextField label={t.sourceYear} type="number" inputMode="numeric" min={1990} max={2100} dir="ltr"
            value={values.source_year} onChange={set('source_year')} />
          <TextField label={t.sourceExam} hint={t.sourceExamHint} value={values.source_exam} onChange={set('source_exam')} maxLength={200} />
          <TextField label={t.tags} hint={t.tagsHint} value={values.tags} onChange={set('tags')} />
        </div>
        {multi && (
          <label className={styles.neutralRow}>
            <input type="checkbox" checked={values.is_language_neutral}
              onChange={(e) => { setNotice(''); setValues((v) => ({ ...v, is_language_neutral: e.target.checked, programming_language: e.target.checked ? '' : v.programming_language })); }} />
            <span>{vt.neutral}<br /><span className={styles.muted}>{vt.neutralHint}</span></span>
          </label>
        )}
        {multi && !values.is_language_neutral && !values.programming_language && (
          <p className={styles.muted}>{vt.unclassifiedHint}</p>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="sec-content">
        <div className={styles.panelHead}>
          <h2 id="sec-content" className={styles.panelTitle}>{t.sectionContent}</h2>
        </div>
        <MarkdownField previewFirst autoGrow maxRows={28} label={t.body} hint={t.bodyHint} rows={2} value={values.body_md} onChange={set('body_md')} />
        {hasCode && (
          <div className={styles.codeField}>
            <span className={styles.fieldLabel}>{t.starterCode}</span>
            <CodeEditor value={values.starter_code} onChange={set('starter_code')} language={lang} label={t.starterCode} minHeight="120px" />
          </div>
        )}
        {imagesOnQ.data === true && imagesQ.status === 'ready' && (
          <QuestionImagesEditor items={images} onChange={(list) => { setNotice(''); setImages(list); }} />
        )}
      </section>

      {partsOnQ.data === true && partsQ.status === 'ready' && (
        <section className={styles.panel} aria-labelledby="sec-parts">
          <h2 id="sec-parts" className={styles.panelTitle}>{t.sectionParts}</h2>
          <p className={styles.muted}>{parts.length > 0 ? t.partsOwnSecrets : t.partsExplain}</p>
          {parts.length === 0 && (
            <SplitPartsOffer values={values} onSplit={(plan) => {
              setSplitUndo(values.body_md);
              setValues((v) => ({ ...v, body_md: plan.stem }));
              setParts(plan.parts);
              setNotice(t.splitDone(plan.parts.length));
            }} />
          )}
          {splitUndo !== null && parts.length > 0 && (
            <div>
              <Button type="button" variant="ghost" icon={Undo2} onClick={() => {
                setValues((v) => ({ ...v, body_md: splitUndo }));
                setParts([]); setSplitUndo(null); setNotice('');
              }}>{t.splitUndo}</Button>
            </div>
          )}
          <PartsEditor parts={parts} onChange={(list) => { setNotice(''); setParts(list); }} hasCode={hasCode} language={lang}
            imagesOn={imagesOnQ.data === true} solutionImagesOn={solOn} />
        </section>
      )}

      <section className={styles.panel} aria-labelledby="sec-topics">
        <h2 id="sec-topics" className={styles.panelTitle}>{t.sectionTopics}</h2>
        <p className={styles.muted}>{t.topicsExplain}</p>
        {topicsQ.status === 'loading' && <LoadingState />}
        {topicsQ.status === 'error' && <ErrorState message={errors.generic} onRetry={topicsQ.reload} />}
        {topicsQ.status === 'ready' && (
          <TopicPicker topics={topicsQ.data} selected={values.topic_ids} onChange={set('topic_ids')} />
        )}
      </section>

      {!withParts && (<>
      <section className={`${styles.panel} ${styles.secret}`} aria-labelledby="sec-hints">
        <h2 id="sec-hints" className={styles.panelTitle}><Lock size={18} aria-hidden="true" />{t.sectionHints}</h2>
        <p className={styles.muted}>{t.hintsExplain}</p>
        <div className={styles.grid2}>
          <MarkdownField previewFirst variant="compact" autoGrow maxRows={12} label={t.hint1} rows={2} value={values.hint1} onChange={set('hint1')} />
          <MarkdownField previewFirst variant="compact" autoGrow maxRows={12} label={t.hint2} rows={2} value={values.hint2} onChange={set('hint2')} />
        </div>
        {(values.hint2.trim() || values.hint3.trim()) && (
          <MarkdownField previewFirst variant="compact" autoGrow maxRows={12} label={t.hint3} rows={2} value={values.hint3} onChange={set('hint3')} />
        )}
      </section>

      <section className={`${styles.panel} ${styles.secret}`} aria-labelledby="sec-solution" data-image-scope={solOn ? 'solution' : undefined}>
        <h2 id="sec-solution" className={styles.panelTitle}><Lock size={18} aria-hidden="true" />{t.sectionSolution}</h2>
        <p className={styles.muted}>{t.solutionExplain}</p>
        {hasCode && (
          <div className={styles.codeField}>
            <span className={styles.fieldLabel}>{t.solutionCode}</span>
            <CodeEditor value={values.solution_code} onChange={set('solution_code')} language={lang} label={t.solutionCode} />
          </div>
        )}
        <MarkdownField previewFirst autoGrow maxRows={28} label={t.explanation} rows={2} value={values.explanation_md} onChange={set('explanation_md')} />
        {solOn && solImagesQ.status === 'ready' && (
          <QuestionImagesEditor compact scope="solution" items={solImages} testId="solution-images" addLabel={t.solutionImagesAdd}
            onChange={(list) => { setNotice(''); setSolImages(list); }} />
        )}
      </section>

      {finalAnswerQ.data === true && (
        <section className={`${styles.panel} ${styles.secret}`} aria-labelledby="sec-final">
          <h2 id="sec-final" className={styles.panelTitle}><Lock size={18} aria-hidden="true" />{t.sectionFinalAnswer}</h2>
          <p className={styles.muted}>{t.finalAnswerExplain}</p>
          <MarkdownField previewFirst variant="full" autoGrow maxRows={16} label={t.finalAnswer} rows={2} value={values.final_answer_md} onChange={set('final_answer_md')} />
        </section>
      )}
      </>)}

      <section className={`${styles.panel} ${styles.private}`} aria-labelledby="sec-notes">
        <h2 id="sec-notes" className={styles.panelTitle}><EyeOff size={18} aria-hidden="true" />{t.sectionNotes}</h2>
        <p className={styles.muted}>{t.notesExplain}</p>
        <MarkdownField previewFirst variant="compact" autoGrow maxRows={12} rows={2} value={values.teacher_notes} onChange={set('teacher_notes')} aria-label={t.sectionNotes} />
      </section>

      <div className={styles.saveBar}>
        <span className={styles.saveState} role="status">
          {error ? <span className={styles.saveError}>{error}</span> : dirty ? t.unsaved : notice}
        </span>
        <Button type="submit" icon={Save} loading={busy} disabled={!dirty && !isNew}>
          {busy ? common.saving : t.save}
        </Button>
      </div>
      {unsavedGuard}
    </form>
  );
}
