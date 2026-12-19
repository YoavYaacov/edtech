import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Select from '../../components/ui/Select';
import { MonitorPlay, Play, Search, Send, Upload, X } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import IconButton from '../../components/ui/IconButton';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import UploadPanel from './UploadPanel';
import LessonTreeView, { StateDot } from './LessonTreeView';
import { buildLessonTree } from './lessonTree';
import PublishDialog from './PublishDialog';
import { availableClassIds, classStates } from './availability';
import { fetchAvailabilityContext, fetchLessons, fetchUploadContext } from './lessonsApi';
import { showToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import { lessonLibrary as lib, lessons as t, lessonsUx as u } from '../../i18n/he';
import styles from './lessons.module.css';
import tree from './lessonTree.module.css';

const STATUS = ['active', 'published', 'draft', 'archived', 'all'];
const matches = (l, status) => (status === 'all' ? true : status === 'archived' ? l.is_archived
  : l.is_archived ? false : status === 'published' ? !!l.published_version_id : status === 'draft' ? !l.published_version_id : true);

// Filters live in the URL, so coming back from a lesson returns to the same filtered list.
export default function LessonsPage() {
  const list = useAsync(fetchLessons, []);
  const ctx = useAsync(fetchUploadContext, []);
  const avail = useAsync(fetchAvailabilityContext, []);
  const [params, setParams] = useSearchParams();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [justPublished, setJustPublished] = useState(() => new Set());
  const q = params.get('q') ?? '';
  const course = params.get('course') ?? '';
  const status = STATUS.includes(params.get('status')) ? params.get('status') : 'active';
  const set = (k, v, def = '') => setParams((p) => { const n = new URLSearchParams(p); if (!v || v === def) n.delete(k); else n.set(k, v); return n; }, { replace: true });

  // quick publish opens the shared publish dialog ("to whom"); the dialog does the publishing
  const [pub, setPub] = useState(null); // { lesson, versionId }
  const openPublish = (l) => {
    const latest = [...l.versions].sort((x, y) => y.version_no - x.version_no)[0];
    setPub({ lesson: l, versionId: latest.id });
  };
  function closePublish(didPublish) {
    setPub(null);
    if (didPublish) { showToast(t.published); list.reload(); avail.reload(); }
  }
  // a lesson's state, as a coloured dot whose words are its tooltip: draft / waiting for a topic / open to N classes
  const stateOf = (l) => {
    if (l.is_archived) return { tone: 'archived', label: t.statusArchived };
    if (!isLive(l)) return { tone: 'draft', label: u.listStatus.draft };
    if (!avail.data) return { tone: 'live', label: t.statusPublished };
    const a = avail.data;
    const classes = a.classes.filter((c) => c.course_id === l.course_id);
    const states = classStates({ lessonTopicIds: l.topics.map((x) => x.topic_id), topics: a.topics.filter((x) => x.course_id === l.course_id),
      statuses: a.statuses, classes, early: a.early.filter((e) => e.lesson_id === l.id).map((e) => e.class_id) });
    const n = availableClassIds(states).size;
    return n > 0 ? { tone: 'live', label: u.listStatus.open(n) } : { tone: 'waiting', label: u.listStatus.waiting };
  };

  const loading = list.status === 'loading' || ctx.status === 'loading';
  const failed = list.status === 'error' || ctx.status === 'error';
  const all = list.data ?? [];
  const courses = [...new Map(all.filter((l) => l.course).map((l) => [l.course_id, l.course.title])).entries()];
  const needle = q.trim().toLowerCase();
  const isLive = (l) => !!l.published_version_id || justPublished.has(l.id);
  const shown = all.filter((l) => matches({ ...l, published_version_id: isLive(l) ? 'x' : null }, status) && (!course || l.course_id === course) && (!needle || l.title.toLowerCase().includes(needle)));
  // the panel stays mounted (its upload queue must survive list reloads); it is shown on demand, and always when there is nothing yet
  const showUpload = uploadOpen || (!loading && !failed && all.length === 0);

  // the list as the topic tree: one tree per subject (in the subjects' own order), a lesson under each topic it belongs to
  const courseOrder = (ctx.data ?? []).map((c) => c.id);
  const topicsOf = (courseId) => (ctx.data ?? []).find((c) => c.id === courseId)?.topics ?? [];
  const groups = [...new Map(shown.map((l) => [l.course_id ?? '_', { id: l.course_id ?? '_', title: l.course?.title ?? '', lessons: [] }])).values()]
    .sort((a, b) => (courseOrder.indexOf(a.id) + 1 || 1e9) - (courseOrder.indexOf(b.id) + 1 || 1e9));
  for (const l of shown) groups.find((g) => g.id === (l.course_id ?? '_')).lessons.push({ ...l, topicIds: l.topics.map((x) => x.topic_id) });
  const renderLesson = (l) => {
    const st = stateOf(l);
    return (
      <li key={l.id} className={tree.item}>
        <Link to={`/teacher/lessons/${l.id}`} state={{ from: window.location.search }} className={tree.link} aria-label={`${u.settings}: ${l.title}`}>
          <StateDot tone={st.tone} label={st.label} />
          <span className={tree.name}>{l.title}</span>
        </Link>
        {!l.is_archived && !isLive(l) && l.versions.length > 0 && (
          <IconButton icon={Send} label={`${u.publishQuick}: ${l.title}`} onClick={() => openPublish(l)} />
        )}
        <IconButton icon={Play} label={`${u.view}: ${l.title}`} to={`/teacher/lessons/${l.id}?view=1`} state={{ from: window.location.search }} />
      </li>
    );
  };

  return (
    <>
      <PageHeader title={t.title}
        actions={<IconButton icon={uploadOpen ? X : Upload} label={uploadOpen ? u.closeUpload : u.upload} variant={uploadOpen ? 'ghost' : 'secondary'}
          onClick={() => setUploadOpen((o) => !o)} />} />
      {loading && <LoadingState />}
      {failed && <ErrorState message={t.loadError} onRetry={() => { list.reload(); ctx.reload(); }} />}
      {!loading && !failed && (
        <>
          <div hidden={!showUpload} className={styles.uploadWrap}>
            <UploadPanel courses={ctx.data} lessons={all} onSaved={list.reload} />
          </div>
          {all.length > 0 && (
            <div className={styles.toolbar} role="search">
              <label className={styles.searchBox}>
                <Search size={18} aria-hidden="true" />
                <input type="search" value={q} placeholder={u.search} aria-label={u.search} onChange={(e) => set('q', e.target.value)} />
              </label>
              {courses.length > 1 && (
                <Select className={styles.filter} label={u.filterCourse} value={course} onChange={(e) => set('course', e.target.value)}>
                  <option value="">{u.allCourses}</option>
                  {courses.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                </Select>
              )}
              <Select className={styles.filter} label={u.filterStatus} value={status} onChange={(e) => set('status', e.target.value, 'active')}>
                {STATUS.map((s) => <option key={s} value={s}>{u.statuses[s]}</option>)}
              </Select>
            </div>
          )}
          {all.length === 0 ? <EmptyState icon={MonitorPlay} title={t.empty} body={t.emptyBody} />
            : shown.length === 0 ? <p className={styles.muted}>{u.noMatch}</p> : (
              <div>
                {groups.map((g) => (
                  <section key={g.id} aria-label={groups.length > 1 ? g.title : undefined}>
                    {groups.length > 1 && (
                      <h2 className={tree.courseTitle}>{g.title}<span className={tree.courseCount}>{lib.count(g.lessons.length)}</span></h2>
                    )}
                    <LessonTreeView tree={buildLessonTree(topicsOf(g.id), g.lessons)} renderLesson={renderLesson}
                      looseTitle={lib.looseTeacher} storageKey={`teacher-lessons:${g.id}`} headingLevel={groups.length > 1 ? 3 : 2}
                      expandAll={q.trim() !== ''} />
                  </section>
                ))}
              </div>
            )}
        </>
      )}
      <PublishDialog open={!!pub} lesson={pub?.lesson} versionId={pub?.versionId} onClose={closePublish}
        onPublished={(id) => setJustPublished((x) => new Set(x).add(id))} />
    </>
  );
}
