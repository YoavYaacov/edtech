import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, ClipboardList, FileQuestionMark, Library, Search, X } from 'lucide-react';
import Markdown from '../../../components/markdown/Markdown';
import IconButton from '../../../components/ui/IconButton';
import SegmentedControl from '../../../components/ui/SegmentedControl';
import { LoadingState } from '../../../components/ui/States';
import { fetchCourses } from '../../content/contentApi';
import { fetchAssignmentQuestionList, fetchClassAssignments, fetchCourseQuestions, fetchQuestionPreview } from '../liveApi';
import { QuestionBody } from './QuestionSide';
import { liveBoard as t } from '../../../i18n/he';
import styles from './picker.module.css';
import { textDir } from '../../../lib/textDir';

// Choosing the question shown beside the board / the code (Yoav, 31.12): from an assignment of this class (the practice
// being worked on now, a short list) or from the whole bank of a course. Each question is shown as it reads, and the
// chosen one is previewed in full (wording, parts, pictures) before it goes beside the board.
//   onPick(questionId, preview) -> Promise · current: the question shown now · isBoard: the words say "board" or "code"
// starterLabel: the button's words for a code question whose starter code also opens (a programming course)
export default function QuestionPicker({ open, classId, courseId, current = null, isBoard = true, pickLabel = null, starterLabel = null, onPick, onClose }) {
  const ref = useRef(null);
  const [source, setSource] = useState('assignment');
  const [assignments, setAssignments] = useState(null);
  const [asg, setAsg] = useState(null);             // the assignment opened
  const [course, setCourse] = useState(courseId);
  const [pickedId, setPickedId] = useState(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  // the class's assignments, once; with none the bank opens first
  useEffect(() => {
    if (!open || assignments) return undefined;
    let alive = true;
    fetchClassAssignments(classId).then(({ data }) => {
      if (!alive) return;
      setAssignments(data ?? []);
      if (!(data ?? []).length) setSource('bank');
    });
    return () => { alive = false; };
  }, [open, classId, assignments]);
  useEffect(() => { if (open) setPickedId(current ?? null); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <dialog ref={ref} className={styles.dialog} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={isBoard ? t.side : t.sideShowCode}>
      <header className={styles.head}>
        <FileQuestionMark size={20} aria-hidden="true" className={styles.headIcon} />
        <h2 className={styles.title}>{isBoard ? t.side : t.sideShowCode}</h2>
        <SegmentedControl label={t.pickFrom} value={source} onChange={(v) => { setSource(v); setPickedId(null); }}
          options={[{ value: 'assignment', label: t.fromAssignment }, { value: 'bank', label: t.fromBank }]} />
        <span className={styles.grow} />
        <IconButton icon={X} label={t.cancel} onClick={onClose} />
      </header>
      {open && (
        <div className={styles.bank} data-picked={pickedId ? '' : undefined}>
          <div className={styles.listCol}>
            {source === 'assignment'
              ? <FromAssignment assignments={assignments} asg={asg} onOpen={setAsg} pickedId={pickedId} current={current} onPick={setPickedId} />
              : <FromBank course={course} onCourse={(c) => { setCourse(c); setPickedId(null); }} pickedId={pickedId} current={current} onPick={setPickedId} />}
          </div>
          <Preview id={pickedId} current={current} isBoard={isBoard} pickLabel={pickLabel} starterLabel={starterLabel} onBack={() => setPickedId(null)} onPick={onPick} />
        </div>
      )}
    </dialog>
  );
}

function FromAssignment({ assignments, asg, onOpen, pickedId, current, onPick }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!asg) return undefined;
    let alive = true;
    setRows(null);
    fetchAssignmentQuestionList(asg.id).then(({ data }) => { if (alive) setRows(data ?? []); });
    return () => { alive = false; };
  }, [asg]);
  if (!assignments) return <LoadingState />;
  if (!asg) {
    if (!assignments.length) return <p className={styles.quiet}>{t.noAssignments}</p>;
    return (
      <ul className={styles.list} aria-label={t.fromAssignment}>
        {assignments.map((a) => (
          <li key={a.id}>
            <button type="button" className={`${styles.card} ${styles.folder}`} onClick={() => onOpen(a)}>
              <ClipboardList size={18} aria-hidden="true" className={styles.folderIcon} />
              <span className={styles.cardTitle}>{a.title || t.untitledQ}</span>
              {a.status === 'draft' && <span className={styles.chip}>{t.draft}</span>}
            </button>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <>
      <button type="button" className={styles.crumb} onClick={() => onOpen(null)}>
        <ArrowRight size={16} aria-hidden="true" /><span>{t.allAssignments}</span><span className={styles.crumbNow}>{asg.title}</span>
      </button>
      {!rows ? <LoadingState /> : <QuestionList rows={rows} pickedId={pickedId} current={current} onPick={onPick} numbered empty={t.noQuestionsHere} />}
    </>
  );
}

function FromBank({ course, onCourse, pickedId, current, onPick }) {
  const [courses, setCourses] = useState(null);
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    let alive = true;
    fetchCourses().then(({ data }) => { if (alive) setCourses((data ?? []).filter((c) => !c.is_archived)); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!course) return undefined;
    let alive = true;
    setRows(null);
    fetchCourseQuestions(course).then(({ data }) => { if (alive) setRows(data ?? []); });
    return () => { alive = false; };
  }, [course]);
  const shown = useMemo(() => {
    const s = q.trim();
    return (rows ?? []).filter((x) => !s || (x.title ?? '').includes(s) || (x.body_md ?? '').includes(s)).slice(0, 120);
  }, [rows, q]);
  return (
    <>
      {courses && courses.length > 1 && (
        <div className={styles.courses} role="radiogroup" aria-label={t.course}>
          {courses.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={c.id === course} className={styles.courseChip} onClick={() => onCourse(c.id)}>
              <Library size={14} aria-hidden="true" />{c.title}
            </button>
          ))}
        </div>
      )}
      <label className={styles.search}>
        <Search size={16} aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.sideSearch} aria-label={t.sideSearch} />
      </label>
      {!rows ? <LoadingState /> : <QuestionList rows={shown} pickedId={pickedId} current={current} onPick={onPick} empty={rows.length ? t.pickNoMatch : t.sideNone} />}
    </>
  );
}

function QuestionList({ rows, pickedId, current, onPick, numbered = false, empty }) {
  if (!rows.length) return <p className={styles.quiet}>{empty}</p>;
  return (
    <ul className={styles.list}>
      {rows.map((x, i) => (
        <li key={x.id} style={{ animationDelay: `${Math.min(i, 12) * 22}ms` }} className={styles.rowIn}>
          <button type="button" className={styles.card} aria-pressed={pickedId === x.id} onClick={() => onPick(x.id)}>
            <span className={styles.cardTitle}>
              {numbered && <span className={styles.num}>{i + 1}</span>}
              {x.title || t.untitledQ}
              {current === x.id && <span className={styles.chipOn}>{t.shownNow}</span>}
            </span>
            {x.body_md && <span className={styles.cardBody}><Markdown>{clip(x.body_md)}</Markdown></span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Preview({ id, current, isBoard, pickLabel, starterLabel, onBack, onPick }) {
  const [side, setSide] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!id) { setSide(null); return undefined; }
    let alive = true;
    setSide(null);
    fetchQuestionPreview(id).then(({ data }) => { if (alive) setSide(data ?? { q: id, title: '', body: '', images: [], parts: [], paths: [] }); });
    return () => { alive = false; };
  }, [id]);
  return (
    <div className={styles.previewCol}>
      {!id && (
        <div className={styles.emptyPreview}>
          <BookOpen size={28} aria-hidden="true" />
          <p>{t.pickHint}</p>
        </div>
      )}
      {id && (
        <>
          <button type="button" className={styles.back} onClick={onBack}><ArrowRight size={16} aria-hidden="true" />{t.pickBack}</button>
          {!side ? <LoadingState /> : (
            <div className={styles.preview} key={id}>
              <h3 className={styles.previewTitle} dir={textDir(side.title || t.untitledQ)}>{side.title || t.untitledQ}</h3>
              <QuestionBody side={side} />
            </div>
          )}
          <div className={styles.actions}>
            <button type="button" className={styles.primary} disabled={!side || busy || current === id}
              onClick={async () => { setBusy(true); try { await onPick(id, side); } finally { setBusy(false); } }}>
              <BookOpen size={18} aria-hidden="true" />{current === id ? (pickLabel ? t.chosenNow : t.shownNow) : pickLabel ?? (starterLabel && side?.type === 'code' ? starterLabel : isBoard ? t.toSide : t.toSideCode)}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// the start of a question's wording, for its card in the list (whole lines, so a formula is never cut in the middle)
function clip(md) {
  const lines = md.split('\n').filter((l) => l.trim() && !/^!\[/.test(l.trim()));
  let out = '';
  for (const l of lines) { if (out && out.length + l.length > 160) break; out += (out ? '\n\n' : '') + l; }
  return out;
}
