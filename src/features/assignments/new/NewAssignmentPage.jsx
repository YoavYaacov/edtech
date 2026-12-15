import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ClipboardCheck, Compass, Shuffle } from 'lucide-react';
import { useTooltip } from '../../../components/ui/Tooltip';
import PageHeader from '../../../components/ui/PageHeader';
import Button from '../../../components/ui/Button';
import Collapsible from '../../../components/ui/Collapsible';
import Select from '../../../components/ui/Select';
import TextField from '../../../components/ui/TextField';
import Notice from '../../../components/ui/Notice';
import MarkdownField from '../../../components/markdown/MarkdownField';
import { LoadingState } from '../../../components/ui/States';
import { courseLanguageList, fetchCourses, fetchEnrollments } from '../../content/contentApi';
import { fetchClassesOf } from '../../lessons/lessonsApi';
import { isDemoActive } from '../../../demo/demoMode';
import { useAuth } from '../../auth/AuthProvider';
import { createNewModelAssignment } from '../assignmentsApi';
import { useAsync } from '../../../lib/useAsync';
import { assignmentLanguage as al, languages as langNames, newAssignment as t } from '../../../i18n/he';
import { DUE_REQUIRED, KINDS, RESPONSE_MODES, TRACKING, VISIBILITY, applyKind, reconcile, settingsFor, toColumns, validateSettings } from './assignmentModel';
import styles from './newAssignment.module.css';

const opts = (values, labels) => values.map((v) => ({ value: v, label: labels[v] }));

// The new assignment form: kind (defaults only), multiple recipient classes, instructions and every setting editable.
// Demo mode: nothing is written. Live: saves a draft (the new columns are writable since migration M5א-3, 14.12.2026).
const KIND_ICONS = { submission: ClipboardCheck, guided: Compass, free: Shuffle };

// One kind choice: icon + name; the explanation is a tooltip (hover, focus, long-press) and stays in the accessible name.
function KindOption({ kind, checked, onSelect }) {
  const Icon = KIND_ICONS[kind];
  const tip = useTooltip(t.kindHelp[kind], { rest: { onClick: onSelect } });   // the tooltip's handlers chain onSelect
  return (
    <button type="button" role="radio" aria-checked={checked} className={styles.kind} {...tip.triggerProps}>
      <Icon size={20} aria-hidden="true" /><strong>{t.kinds[kind]}</strong>
      <span className="visually-hidden">{t.kindHelp[kind]}</span>
      {tip.node}
    </button>
  );
}

export default function NewAssignmentPage() {
  const demo = isDemoActive();
  const live = !demo;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const courses = useAsync(() => fetchCourses(), []);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState(params.get('course') ?? ''); // prefilled from a class or a private student's page
  const [instructions, setInstructions] = useState('');
  const [s, setS] = useState(settingsFor('submission'));
  const [classIds, setClassIds] = useState([]);
  const [privateIds, setPrivateIds] = useState(() => (params.get('student') ? [params.get('student')] : []));
  const [language, setLanguage] = useState('');
  const [problems, setProblems] = useState([]);
  const [done, setDone] = useState(null);
  const [touched, setTouched] = useState(() => new Set()); // fields the teacher changed by hand: a kind switch never overwrites them

  const list = (courses.data ?? []).filter((c) => !c.is_archived);
  const cid = list.some((c) => c.id === courseId) ? courseId : list[0]?.id ?? '';
  const course = list.find((c) => c.id === cid);
  const langs = courseLanguageList(course);
  // Multi-language course: the assignment's one language (the server defaults to the primary one when omitted).
  const lang = langs.length > 1 ? (langs.includes(language) ? language : course.programming_language) : undefined;
  const classes = useAsync(() => (cid ? fetchClassesOf(cid) : Promise.resolve({ data: [] })), [cid]);
  const enrolled = useAsync(() => (cid ? fetchEnrollments(cid) : Promise.resolve({ data: [] })), [cid]);

  if (courses.status === 'loading') return <LoadingState />;

  const set = (patch) => { setProblems([]); setTouched((cur) => new Set([...cur, ...Object.keys(patch)])); setS((cur) => reconcile({ ...cur, ...patch })); };
  const toggleClass = (id) => setClassIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const togglePrivate = (id) => setPrivateIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const courseClasses = (classes.data ?? []).filter((c) => (c.kind ?? 'class') === 'class');
  const chosen = classIds.filter((id) => courseClasses.some((c) => c.id === id));
  // private students of this course (M12): enrolled and in no regular class of it
  const inClass = new Set(courseClasses.flatMap((c) => (c.members ?? []).map((m) => m.student_id)));
  const privates = (enrolled.data ?? []).map((e) => e.student).filter((x) => x && !inClass.has(x.id))
    .sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? '', 'he'));
  const chosenPrivate = privateIds.filter((id) => privates.some((x) => x.id === id));

  async function submit(e) {
    e.preventDefault();
    if (saving) return undefined;
    const errs = [...(title.trim() ? [] : ['title']), ...(cid ? [] : ['course']), ...validateSettings(s)];
    if (errs.length) return setProblems(errs);
    if (!live) {
      setDone({ title: title.trim(), course_id: cid, ...(lang ? { programming_language: lang } : {}), class_ids: chosen, private_ids: chosenPrivate, instructions_md: instructions, ...toColumns(s) });
      return undefined;
    }
    setSaving(true);
    setSaveError(false);
    const { data, error } = await createNewModelAssignment(user.id, { courseId: cid, title: title.trim(), instructions, language: lang, columns: toColumns(s), classIds: chosen, privateIds: chosenPrivate });
    setSaving(false);
    if (data?.id) return navigate(`/teacher/assignments/${data.id}`, { state: error ? { recipientsFailed: true, languageMismatch: error.message === 'recipient_language_mismatch' } : undefined });
    setSaveError(true);
    return undefined;
  }

  if (done) {
    return (
      <>
        <PageHeader title={t.doneTitle} />
        <div className={styles.panel}>
          <p className={styles.muted}>{t.doneBody}</p>
          <ul className={styles.summary}>{Object.entries(done).filter(([k]) => k !== 'instructions_md').map(([k, v]) => <li key={k}>{k}: {JSON.stringify(v)}</li>)}</ul>
          <div><Button variant="secondary" onClick={() => { setDone(null); setTitle(''); setInstructions(''); setClassIds([]); setPrivateIds([]); setS(settingsFor('submission')); setTouched(new Set()); }}>{t.again}</Button></div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title={t.title} />
      {!live && <Notice>{t.demoNote}</Notice>}
      <form className={styles.form} onSubmit={submit} noValidate>
        <div className={styles.row}>
          <TextField label={t.name} value={title} onChange={(e) => { setProblems([]); setTitle(e.target.value); }} maxLength={200} />
          {list.length > 1 && <Select label={t.course} value={cid} options={list.map((c) => ({ value: c.id, label: c.title }))} onChange={(e) => { setCourseId(e.target.value); setClassIds([]); setPrivateIds([]); }} />}
          {langs.length > 1 && <Select label={al.label} value={lang} hint={al.hint} options={langs.map((l) => ({ value: l, label: langNames[l] ?? l }))} onChange={(e) => setLanguage(e.target.value)} />}
        </div>

        <div className={styles.panel} role="radiogroup" aria-label={t.kind}>
          <p className={styles.legend}>{t.kind}</p>
          <div className={styles.kinds}>
            {KINDS.map((k) => (
              <KindOption key={k} kind={k} checked={s.kind === k} onSelect={() => { setProblems([]); setS((cur) => applyKind(cur, k, touched)); }} />
            ))}
          </div>
        </div>

        <div className={styles.panel} role="group" aria-label={t.recipients}>
          <p className={styles.legend}>{t.recipients}</p>
          {courseClasses.length === 0 && privates.length === 0 && <p className={styles.muted}>{t.recipientsNone}</p>}
          {courseClasses.length > 0 && (
            <div className={styles.recipientGroup} role="group" aria-label={t.recipientClasses}>
              {privates.length > 0 && <p className={styles.subLegend}>{t.recipientClasses}</p>}
              <div className={styles.checks}>
                {courseClasses.map((c) => (
                  <label key={c.id} className={styles.check}>
                    <input type="checkbox" checked={chosen.includes(c.id)} onChange={() => toggleClass(c.id)} />{c.title}
                  </label>
                ))}
              </div>
            </div>
          )}
          {privates.length > 0 && (
            <div className={styles.recipientGroup} role="group" aria-label={t.recipientPrivate}>
              <p className={styles.subLegend}>{t.recipientPrivate}</p>
              <div className={styles.checks}>
                {privates.map((x) => (
                  <label key={x.id} className={styles.check}>
                    <input type="checkbox" checked={chosenPrivate.includes(x.id)} onChange={() => togglePrivate(x.id)} />{x.full_name}
                  </label>
                ))}
              </div>
            </div>
          )}
          {(chosen.length > 0 || chosenPrivate.length > 0) && <p className={styles.muted} role="status">{t.recipientsChosen(chosen.length, chosenPrivate.length)}</p>}
        </div>

        <MarkdownField previewFirst variant="compact" autoGrow label={t.instructions} rows={2} maxRows={16} value={instructions} onChange={(e) => setInstructions(e.target.value)} />

        <div className={styles.panel}>
          <div className={styles.row}>
            <TextField type="datetime-local" label={DUE_REQUIRED[s.kind] ? t.dueRequired : t.due} value={s.due_at} onChange={(e) => set({ due_at: e.target.value })} />
            {s.due_at && s.kind === 'submission' && (
              <label className={styles.check}><input type="checkbox" checked={s.allow_late_submission} onChange={(e) => set({ allow_late_submission: e.target.checked })} />{t.allowLate}</label>
            )}
          </div>
        </div>

        <Collapsible title={t.settings} defaultOpen={false} headingLevel={2}>
          <div className={styles.settings}>
            <div className={styles.group}>
              <div className={styles.row}>
                <Select label={t.responseMode} value={s.response_mode} options={opts(RESPONSE_MODES, t.responseModes)} onChange={(e) => set({ response_mode: e.target.value })} />
                <Select label={t.tracking} value={s.tracking_level} options={opts(TRACKING, t.trackings)} onChange={(e) => set({ tracking_level: e.target.value })} />
              </div>
            </div>
            <div className={styles.group}>
              <div className={styles.checks}>
                <label className={styles.check}><input type="checkbox" checked={s.submission_required} onChange={(e) => set({ submission_required: e.target.checked })} />{t.submissionRequired}</label>
                <label className={styles.check}><input type="checkbox" checked={s.hints_enabled} onChange={(e) => set({ hints_enabled: e.target.checked })} />{t.hintsEnabled}</label>
                {s.hints_enabled && <label className={styles.check}><input type="checkbox" checked={s.hints_staged} onChange={(e) => set({ hints_staged: e.target.checked })} />{t.hintsStaged}</label>}
              </div>
            </div>
            {[['answer', t.answerVisibility], ['solution', t.solutionVisibility]].map(([k, label]) => (
              <fieldset key={k} className={styles.reveal}>
                <legend className={styles.legend}>{label}</legend>
                <div className={styles.row}>
                  <Select label={t.revealWhen} value={s[`${k}_visibility`]}
                    options={opts(VISIBILITY, t.visibilities).map((o) => ({ ...o, disabled: o.value === 'after_submission' && !s.submission_required }))}
                    onChange={(e) => set({ [`${k}_visibility`]: e.target.value })} />
                  {s[`${k}_visibility`] !== 'never' && <TextField type="datetime-local" label={t.revealAt} value={s[`${k}_reveal_at`]} onChange={(e) => set({ [`${k}_reveal_at`]: e.target.value })} />}
                </div>
              </fieldset>
            ))}
            {!s.submission_required && <p className={styles.muted}>{t.needsSubmissionNote}</p>}
          </div>
        </Collapsible>

        {problems.length > 0 && <p className={styles.error} role="alert">{problems.map((p) => t.errors[p] ?? p).join(' ')}</p>}
        {saveError && <p className={styles.error} role="alert">{t.saveFailed}</p>}
        <div><Button type="submit" icon={Check} disabled={saving} aria-busy={saving}>{t.create}</Button></div>
      </form>
    </>
  );
}
