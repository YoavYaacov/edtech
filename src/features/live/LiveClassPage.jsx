import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BookMarked, FileCode2, FilePlus2, History, NotebookPen, PenLine, Radio, Trash2 } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import SegmentedControl from '../../components/ui/SegmentedControl';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { showToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import { forClass, useLiveRefresh } from '../../lib/live';
import { fetchClassInfo } from '../classes/classesApi';
import { createLive, deleteLive, fetchLiveList, fetchQuestionStarter } from './liveApi';
import { TEMPLATES } from './liveSync';
import { LessonPick, QuestionPick, whenOf } from './LivePickers';
import { LiveNowBar } from './LiveNow';
import { live as t, liveBoard as tb, errors } from '../../i18n/he';
import styles from './live.module.css';

// The class's live lessons (teacher): start a new one (or prepare it without broadcasting), go back to the open one,
// and the history of lessons that took place, each of which can be opened again or used as the base of a new one.
const SOURCES = [
  { key: 'board', icon: PenLine },
  { key: 'template', icon: FileCode2 },
  { key: 'empty', icon: FilePlus2 },
  { key: 'question', icon: BookMarked },
  { key: 'lesson', icon: History },
];

export default function LiveClassPage() {
  const { classId } = useParams();
  const navigate = useNavigate();
  const cls = useAsync(() => fetchClassInfo(classId), [classId]);
  const list = useAsync(() => fetchLiveList(classId), [classId]);
  useLiveRefresh(['live'], list.reload, { filter: forClass(classId) });
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState(null);
  const [sourcePick, setSource] = useState(null);
  const [question, setQuestion] = useState(null);
  const [fromLesson, setFromLesson] = useState(null);
  const [busy, setBusy] = useState(null);
  const [askDelete, setAskDelete] = useState(null);

  if (cls.status === 'loading') return <LoadingState />;
  if (cls.status === 'error' || !cls.data) return <ErrorState message={errors.generic} onRetry={cls.reload} />;
  const c = cls.data;
  const lang = language ?? (c.course?.programming_language === 'csharp' ? 'csharp' : 'java');
  // a course without a programming language (maths) starts on the board; a programming course on the basic program
  const source = sourcePick ?? (c.course?.programming_language ? 'template' : 'board');
  const lessons = list.data ?? [];
  const open = lessons.find((l) => l.status === 'live' || l.status === 'paused');
  const past = lessons.filter((l) => l !== open);
  const ready = source === 'question' ? Boolean(question) : source === 'lesson' ? Boolean(fromLesson) : true;

  async function start(status) {
    setBusy(status);
    let code = source === 'template' ? TEMPLATES[lang] : '';
    let itemTitle = null;
    let language2 = lang;
    if (source === 'question' && question) {
      const { data, error } = await fetchQuestionStarter(question.id, lang);
      if (error || !data) { setBusy(null); showToast(errors.generic, { kind: 'error' }); return; }
      code = data.code; itemTitle = (data.title ?? '').slice(0, 80); language2 = data.language === 'csharp' ? 'csharp' : 'java';
    }
    const res = await createLive({ classId, title, language: language2, code: source === 'board' ? '' : code, status, from: source === 'lesson' ? fromLesson?.id : null, itemTitle, kind: source === 'board' ? 'board' : 'code' });
    setBusy(null);
    if (res.data?.ok) { navigate(`/teacher/live/${res.data.lesson_id}`); return; }
    showToast(res.data?.reason === 'already_live' ? t.alreadyLive : errors.generic, { kind: 'error' });
    if (res.data?.reason === 'already_live') list.reload();
  }
  async function remove() {
    const id = askDelete?.id;
    setAskDelete(null);
    const res = await deleteLive(id);
    if (res.error || !res.data?.ok) showToast(errors.generic, { kind: 'error' });
    else showToast(t.deletedToast);
    list.reload();
  }
  const draftAsked = askDelete?.status === 'draft';

  return (
    <>
      <PageHeader title={t.name} subtitle={c.title} back={{ to: `/teacher/classes/${classId}`, label: c.title }} />
      {open && <LiveNowBar lesson={open} href={`/teacher/live/${open.id}`} label={t.back} />}
      <div className={styles.startGrid}>
        {!open && (
          <section className={styles.card} aria-labelledby="live-new">
            <h2 className={styles.cardHead} id="live-new"><span className={styles.cardIcon}><Radio size={18} aria-hidden="true" /></span>{t.newLesson}</h2>
            <input className={styles.field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t.titlePh} maxLength={120} aria-label={t.titlePh} />
            {source !== 'board' && source !== 'lesson' && (
              <SegmentedControl label={t.language} value={lang} onChange={setLanguage}
                options={[{ value: 'java', label: 'Java' }, { value: 'csharp', label: 'C#' }]} />
            )}
            <p className={styles.label}>{t.startFrom}</p>
            <div className={styles.sources}>
              {SOURCES.map(({ key, icon: Icon }) => (
                <button key={key} type="button" className={styles.source} aria-pressed={source === key} onClick={() => setSource(key)}>
                  <Icon size={18} aria-hidden="true" />
                  <span className={styles.sourceName}>{key === 'board' ? tb.fromBoard : t.from[key]}</span>
                  <span className={styles.sourceHint}>{key === 'board' ? tb.fromBoardHint : t.fromHint[key]}</span>
                </button>
              ))}
            </div>
            {source === 'question' && <QuestionPick courseId={c.course_id} value={question?.id} onPick={setQuestion} />}
            {source === 'lesson' && <LessonPick classId={classId} value={fromLesson?.id} onPick={setFromLesson} />}
            <div className={styles.actions}>
              <Button icon={Radio} onClick={() => start('live')} loading={busy === 'live'} disabled={!ready || Boolean(busy)} data-testid="live-start">{t.start}</Button>
              <IconButton icon={NotebookPen} label={t.prepareTip} variant="secondary" onClick={() => start('draft')} loading={busy === 'draft'} disabled={!ready || Boolean(busy)} />
            </div>
          </section>
        )}
        <section className={styles.card} aria-labelledby="live-history">
          <h2 className={styles.cardHead} id="live-history"><span className={styles.cardIcon}><History size={18} aria-hidden="true" /></span>{t.history}</h2>
          {list.status === 'loading' ? <LoadingState /> : !past.length ? <p className={styles.quiet}>{t.noHistory}</p> : (
            <ul className={styles.history}>
              {past.map((l) => (
                <li key={l.id} className={styles.hRow}>
                  <Link className={styles.hMain} to={`/teacher/live/${l.id}`}>
                    <span className={styles.hTitle}>{t.title(l.title)}</span>
                    <span className={styles.hSub}>{whenOf(l)} · {t.examples(l.items)} · {t.status[l.status]}</span>
                  </Link>
                  <IconButton icon={Trash2} label={l.status === 'draft' ? t.deleteDraft : t.deleteLesson} onClick={() => setAskDelete(l)} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <ConfirmDialog open={Boolean(askDelete)} danger title={draftAsked ? t.deleteDraftTitle : t.deleteLessonTitle}
        body={draftAsked ? t.deleteDraftBody : t.deleteLessonBody} confirmLabel={draftAsked ? t.deleteDraft : t.deleteLesson}
        onCancel={() => setAskDelete(null)} onConfirm={remove} />
    </>
  );
}
