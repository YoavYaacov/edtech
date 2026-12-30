import { useEffect, useState } from 'react';
import PublishDialog from './PublishDialog';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Check, ChevronRight, Hash, Play, RotateCcw, Send, Settings, XCircle } from 'lucide-react';
import { useBackClick } from '../../components/ui/BackLink';
import PageHeader from '../../components/ui/PageHeader';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import ActionMenu from '../../components/ui/ActionMenu';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import SegmentedControl from '../../components/ui/SegmentedControl';
import Notice from '../../components/ui/Notice';
import Badge from '../../components/ui/Badge';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import TopicPicker from '../questions/TopicPicker';
import LessonFrame from './LessonFrame';
import { useAuth } from '../auth/AuthProvider';
import { pickCodeLang, readCodeLang, writeCodeLang } from './codeLang';
import { useLessonDone } from './useLessonDone';
import { archiveLesson, fetchBundle, fetchClassesOf, fetchLesson, restoreVersion, setEarlyAccess, setLessonNumber, setLessonTopics, unpublishLesson } from './lessonsApi';
import { parseLessonNumber } from './lessonNumber';
import { useTooltip } from '../../components/ui/Tooltip';
import { classLabel } from '../classes/classKind';
import { fetchTopics } from '../content/contentApi';
import { showToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import { errors, formatDate, lessonNumbers as ln, lessons as t, lessonsUx as u, privateStudent as ps } from '../../i18n/he';
import styles from './lessons.module.css';

// pastel hue of each version's number (the live version is always mint)
const VER_HUES = ['lavender', 'sky', 'peach', 'butter', 'rose'];

// Full-width viewer of one version: the lesson gets the screen, with a one-line bar and a way back.
function Viewer({ lesson, versions, versionId, listHref, settingsTo }) {
  const onBack = useBackClick(listHref);
  const onDone = useLessonDone(listHref);
  const { user } = useAuth();
  const courseId = lesson.course?.id ?? lesson.course_id ?? null;
  const codeLang = pickCodeLang({ saved: readCodeLang(user?.id, courseId), course: lesson.course?.programming_language });
  const v = versions.find((x) => x.id === versionId) ?? versions.find((x) => x.id === lesson.published_version_id) ?? versions[0];
  const html = useAsync(() => (v ? fetchBundle(v.id) : Promise.resolve({ data: null, error: null })), [v?.id]);
  return (
    <div className={styles.viewer} data-lesson-page="">
      <div className={styles.viewerBar}>
        <IconButton icon={ChevronRight} label={t.back} to={listHref} onClick={onBack} />
        <h1>{lesson.lesson_number && <span className={styles.lessonNum} dir="ltr">{lesson.lesson_number}</span>}{lesson.title}</h1>
        {v && <Badge tone="neutral">{u.viewing(v.version_no)}</Badge>}
        <IconButton icon={Settings} label={u.settings} to={settingsTo} state={{ from: listHref.slice('/teacher/lessons'.length) }} />
      </div>
      {html.status === 'loading' && <LoadingState />}
      {(html.status === 'error' || (html.status === 'ready' && !html.data)) && <ErrorState message={errors.generic} onRetry={html.reload} />}
      {html.data && <div className={styles.viewerFrame}><LessonFrame html={html.data} title={lesson.title} fill
        codeLang={codeLang} onCodeLang={(l) => writeCodeLang(user?.id, courseId, l)} onDone={onDone} /></div>}
    </div>
  );
}

// The lesson's number (M26): a small field under the title. The tick appears only when the text changed; Enter saves too.
// Empty = no number. The server normalises it ("01.02" → "1.2") and refuses anything that is not numbers and dots.
function NumberField({ lesson, disabled, save }) {
  const [text, setText] = useState(lesson.lesson_number ?? '');
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(lesson.lesson_number ?? ''); setBad(false); }, [lesson.lesson_number]);
  const tip = useTooltip(ln.hint);
  const dirty = text.trim() !== (lesson.lesson_number ?? '');
  async function submit(e) {
    e?.preventDefault();
    if (!dirty || disabled) return;
    const v = text.trim();
    if (v && !parseLessonNumber(v)) { setBad(true); return; }
    setBad(false);
    await save(v);
  }
  return (
    <form className={styles.numRow} onSubmit={submit}>
      <span className={styles.numIcon} aria-hidden="true" {...tip.triggerProps}><Hash size={16} />{tip.node}</span>
      <input className={styles.numInput} dir="ltr" inputMode="decimal" autoComplete="off" placeholder="1.1" value={text}
        aria-label={ln.label} aria-invalid={bad || undefined} aria-describedby={bad ? 'lesson-num-bad' : undefined}
        onChange={(e) => { setText(e.target.value); setBad(false); }} />
      {dirty && <span className="motion-fade-in"><IconButton icon={Check} label={ln.save} type="submit" disabled={disabled} /></span>}
      {bad && <span id="lesson-num-bad" className={styles.numBad} role="alert">{ln.bad}</span>}
    </form>
  );
}

export default function LessonDetailPage() {
  const { lessonId } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const q = useAsync(() => fetchLesson(lessonId), [lessonId]);
  const courseId = q.data?.lesson.course_id;
  const topicsQ = useAsync(() => (courseId ? fetchTopics(courseId) : Promise.resolve({ data: [], error: null })), [courseId]);
  const classesQ = useAsync(() => (courseId ? fetchClassesOf(courseId) : Promise.resolve({ data: [], error: null })), [courseId]);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(['versions', 'topics', 'availability'].includes(params.get('tab')) ? params.get('tab') : 'versions');
  const [restoring, setRestoring] = useState(null);
  const [pubV, setPubV] = useState(null); // version being published through the shared dialog
  const fromSearch = location.state?.from ?? '';
  const listHref = `/teacher/lessons${fromSearch}`;

  useEffect(() => { if (q.data) setPicked(q.data.lesson.topics.map((x) => x.topic_id)); }, [q.data]);

  if (q.status === 'loading') return <LoadingState />;
  if (q.status === 'error') return <ErrorState message={t.loadError} onRetry={q.reload} />;
  if (!q.data) return <EmptyState title={t.notFound} action={<Link to="/teacher/lessons">{t.back}</Link>} />;
  const { lesson, versions, early } = q.data;

  if (params.get('view')) {
    return <Viewer lesson={lesson} versions={versions} versionId={params.get('v')} listHref={`/teacher/lessons${location.state?.from ?? ''}`} settingsTo={location.pathname} />;
  }

  async function act(fn, okMsg) {
    setBusy(true); setError('');
    const { data, error: err } = await fn();
    setBusy(false);
    if (err) { setError(errors.generic); return false; }
    if (data && data.ok === false) { setError(t.publishReasons[data.reason] ?? t.reasons[data.reason] ?? (data.reason === 'bad_number' ? ln.bad : errors.generic)); return false; }
    if (okMsg) showToast(okMsg);
    q.reload();
    return true;
  }
  const same = picked && picked.length === lesson.topics.length && picked.every((x) => lesson.topics.some((y) => y.topic_id === x));
  const noTopics = lesson.topics.length === 0;
  const latest = versions[0];

  return (
    <div className={styles.detailBody}>
      <PageHeader title={lesson.title} subtitle={lesson.course?.title} back={{ to: listHref, label: t.back }}
        actions={(
          <>
            <IconButton icon={Play} label={u.view} to="?view=1" state={location.state} />
            <ActionMenu label={u.more} items={lesson.is_archived
              ? [{ label: t.unarchive, icon: ArchiveRestore, onSelect: () => act(() => archiveLesson(lesson.id, false)) }]
              : [{ label: t.archive, icon: Archive, onSelect: () => act(() => archiveLesson(lesson.id, true)) }]} />
          </>
        )} />
      <NumberField lesson={lesson} disabled={busy}
        save={(v) => act(() => setLessonNumber(lesson.id, v), v ? ln.saved : ln.removed)} />
      {error && <Notice tone="error">{error}</Notice>}
      {noTopics && !lesson.is_archived && <Notice tone="info">{t.publishReasons.no_topics}</Notice>}

      <SegmentedControl className={styles.tabs} label={u.tabs} value={tab} onChange={setTab}
        options={[{ value: 'versions', label: `${u.tabVersions} (${versions.length})` }, { value: 'topics', label: u.tabTopics }, { value: 'availability', label: u.tabAvailability }]} />

      <div key={tab} className="motion-fade-in">
      {tab === 'versions' && (
        <>
          <ol className={styles.verList}>
            {versions.map((v) => {
              const live = v.id === lesson.published_version_id;
              const menu = [];
              if (live) menu.push({ label: t.unpublish, icon: XCircle, onSelect: () => act(() => unpublishLesson(lesson.id), t.unpublished) });
              if (!live && v.version_no < latest.version_no) menu.push({ label: t.restore, icon: RotateCcw, disabled: lesson.is_archived || noTopics, onSelect: () => setRestoring(v) });
              return (
                <li key={v.id} className={styles.ver} data-live={live || undefined} data-hue={live ? 'mint' : VER_HUES[(v.version_no - 1) % VER_HUES.length]}>
                  <span className={styles.verNo} aria-hidden="true">{v.version_no}</span>
                  <div className={styles.grow}>
                    <div className={styles.verName}>
                      <span>{t.versionLabel(v.version_no)}</span>
                      {live && <Badge tone="mint">{t.currentlyPublished}</Badge>}
                    </div>
                    <div className={styles.meta}>{formatDate(v.created_at)} · {t.size(v.size_bytes)}
                      {v.origin === 'restore' && ` · ${t.fromRestore(versions.find((x) => x.id === v.restored_from)?.version_no ?? '?')}`}</div>
                  </div>
                  <div className={styles.verActions}>
                    <IconButton icon={Play} label={u.viewVersion(v.version_no)} to={`?view=1&v=${v.id}`} state={location.state} />
                    {live ? <span className={styles.slot} aria-hidden="true" />
                      : <IconButton icon={Send} label={u.publishVersion(v.version_no)} disabled={busy || lesson.is_archived || noTopics} onClick={() => setPubV(v.id)} />}
                    {menu.length > 0 ? <ActionMenu label={u.more} items={menu} /> : <span className={styles.slot} aria-hidden="true" />}
                  </div>
                </li>
              );
            })}
          </ol>
          {versions.length > 1 && <p className={styles.note}>{t.newVersionResetsProgress}</p>}
        </>
      )}

      {tab === 'topics' && (
        <div className={styles.stackGap}>
          {topicsQ.status === 'ready' && picked && (
            <TopicPicker topics={topicsQ.data} selected={picked} onChange={setPicked} storageScope={`lesson:${lesson.id}`} />
          )}
          <div className={styles.actions}>
            <Button disabled={same || busy} onClick={() => act(() => setLessonTopics(lesson.id, picked), t.topicsSaved)}>{t.saveTopics}</Button>
          </div>
        </div>
      )}

      {tab === 'availability' && (
        <div className={styles.stackGap}>
          <p className={styles.note}>{u.earlyShort}</p>
          {classesQ.status === 'ready' && (classesQ.data.length === 0 ? <p className={styles.muted}>{t.noClasses}</p> : classesQ.data.map((c) => (
            <label key={c.id} className={styles.check}>
              <input type="checkbox" checked={early.includes(c.id)} disabled={busy}
                onChange={(e) => act(() => setEarlyAccess(lesson.id, c.id, e.target.checked))} /> {classLabel(c, ps.badge)}
            </label>
          )))}
        </div>
      )}

      </div>

      <ConfirmDialog open={!!restoring} title={u.restoreTitle} body={`${t.restoreNote} ${t.newVersionResetsProgress}`} confirmLabel={u.restoreConfirm} busy={busy}
        onCancel={() => setRestoring(null)}
        onConfirm={async () => { const v = restoring; setRestoring(null); await act(() => restoreVersion(v.id), t.restored); }} />
      <PublishDialog open={!!pubV} lesson={lesson} versionId={pubV}
        onClose={(did) => { setPubV(null); if (did) { showToast(t.published); q.reload(); } }} />
    </div>
  );
}
