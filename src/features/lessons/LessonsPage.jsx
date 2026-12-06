import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MonitorPlay, Play, Search, Send, Settings, Upload, X } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Badge from '../../components/ui/Badge';
import IconButton from '../../components/ui/IconButton';
import Section from '../../components/ui/Section';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import UploadPanel from './UploadPanel';
import { fetchLessons, fetchUploadContext, publishVersion } from './lessonsApi';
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
  const [params, setParams] = useSearchParams();
  const [uploadOpen, setUploadOpen] = useState(false);
  // quick publish: one request per lesson at a time; published ids show immediately, before the reload finishes
  const [busy, setBusy] = useState(() => new Set());
  const [justPublished, setJustPublished] = useState(() => new Set());
  const [notes, setNotes] = useState({}); // lessonId -> { text, to? }
  const inFlight = useRef(new Set());
  const q = params.get('q') ?? '';
  const course = params.get('course') ?? '';
  const status = STATUS.includes(params.get('status')) ? params.get('status') : 'active';
  const set = (k, v, def = '') => setParams((p) => { const n = new URLSearchParams(p); if (!v || v === def) n.delete(k); else n.set(k, v); return n; }, { replace: true });

  async function quickPublish(l) {
    if (inFlight.current.has(l.id)) return;
    const latest = [...l.versions].sort((a, b) => b.version_no - a.version_no)[0];
    inFlight.current.add(l.id); setBusy(new Set(inFlight.current)); setNotes((n) => ({ ...n, [l.id]: null }));
    const { data, error } = await publishVersion(latest.id);
    inFlight.current.delete(l.id); setBusy(new Set(inFlight.current));
    if (error) return setNotes((n) => ({ ...n, [l.id]: { text: errors.generic } }));
    if (data && data.ok === false) {
      return setNotes((n) => ({ ...n, [l.id]: data.reason === 'no_topics'
        ? { text: u.needTopics, to: `/teacher/lessons/${l.id}?tab=topics`, linkLabel: u.goToTopics }
        : { text: t.publishReasons[data.reason] ?? t.reasons[data.reason] ?? errors.generic } }));
    }
    setJustPublished((s) => new Set(s).add(l.id));
    showToast(t.published);
    list.reload();
  }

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
                <select className={styles.filter} aria-label={u.filterCourse} value={course} onChange={(e) => set('course', e.target.value)}>
                  <option value="">{u.allCourses}</option>
                  {courses.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                </select>
              )}
              <select className={styles.filter} aria-label={u.filterStatus} value={status} onChange={(e) => set('status', e.target.value, 'active')}>
                {STATUS.map((s) => <option key={s} value={s}>{u.statuses[s]}</option>)}
              </select>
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
                        : isLive(l) ? <Badge tone="mint">{t.statusPublished}</Badge> : <Badge tone="butter">{t.statusDraft}</Badge>}
                      {!l.is_archived && !isLive(l) && l.versions.length > 0 && (
                        <IconButton icon={Send} label={`${u.publishQuick}: ${l.title}`} loading={busy.has(l.id)} onClick={() => quickPublish(l)} />
                      )}
                      <IconButton icon={Settings} label={`${u.settings}: ${l.title}`} to={`/teacher/lessons/${l.id}`} state={{ from: window.location.search }} />
                      <IconButton icon={Play} label={`${u.view}: ${l.title}`} to={`/teacher/lessons/${l.id}?view=1`} state={{ from: window.location.search }} />
                    </div>
                    {notes[l.id] && (
                      <p className={styles.rowNote} role="alert">{notes[l.id].text}{' '}
                        {notes[l.id].to && <Link to={notes[l.id].to} state={{ from: window.location.search }}>{notes[l.id].linkLabel}</Link>}</p>
                    )}
                  </li>
                ))}
              </Section.List>
            )}
        </>
      )}
    </>
  );
}
