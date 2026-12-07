import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Select from '../../components/ui/Select';
import { MonitorPlay, Play, Search, Send, Settings, Upload, X } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Badge from '../../components/ui/Badge';
import IconButton from '../../components/ui/IconButton';
import Section from '../../components/ui/Section';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import UploadPanel from './UploadPanel';
import PublishDialog from './PublishDialog';
import { availableClassIds, classStates } from './availability';
import { fetchAvailabilityContext, fetchLessons, fetchUploadContext } from './lessonsApi';
import { showToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import { errors, lessons as t, lessonsUx as u } from '../../i18n/he';
import styles from './lessons.module.css';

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
  const statusText = (l) => {
    if (!isLive(l)) return u.listStatus.draft;
    if (!avail.data) return t.statusPublished;
    const a = avail.data;
    const classes = a.classes.filter((c) => c.course_id === l.course_id);
    const states = classStates({ lessonTopicIds: l.topics.map((x) => x.topic_id), topics: a.topics.filter((x) => x.course_id === l.course_id),
      statuses: a.statuses, classes, early: a.early.filter((e) => e.lesson_id === l.id).map((e) => e.class_id) });
    const n = availableClassIds(states).size;
    return n > 0 ? u.listStatus.open(n) : u.listStatus.waiting;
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
              <Section.List>
                {shown.map((l) => (
                  <li key={l.id} className={styles.rowWrap}>
                    <div className={styles.row}>
                      <Link to={`/teacher/lessons/${l.id}`} state={{ from: window.location.search }} className={styles.rowMain}>
                        <span className={styles.name}>{l.title}</span>
                        <span className={styles.meta}>{[l.course?.title, l.topics.length === 0 ? t.noTopics : null].filter(Boolean).join(' · ')}</span>
                      </Link>
                      {l.is_archived ? <Badge tone="neutral">{t.statusArchived}</Badge>
                        : <Badge tone={isLive(l) ? 'mint' : 'butter'}>{statusText(l)}</Badge>}
                      {!l.is_archived && !isLive(l) && l.versions.length > 0 && (
                        <IconButton icon={Send} label={`${u.publishQuick}: ${l.title}`} onClick={() => openPublish(l)} />
                      )}
                      <IconButton icon={Settings} label={`${u.settings}: ${l.title}`} to={`/teacher/lessons/${l.id}`} state={{ from: window.location.search }} />
                      <IconButton icon={Play} label={`${u.view}: ${l.title}`} to={`/teacher/lessons/${l.id}?view=1`} state={{ from: window.location.search }} />
                    </div>
                  </li>
                ))}
              </Section.List>
            )}
        </>
      )}
      <PublishDialog open={!!pub} lesson={pub?.lesson} versionId={pub?.versionId} onClose={closePublish}
        onPublished={(id) => setJustPublished((x) => new Set(x).add(id))} />
    </>
  );
}
