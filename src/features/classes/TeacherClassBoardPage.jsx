import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Link2, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import IconButton from '../../components/ui/IconButton';
import ActionMenu from '../../components/ui/ActionMenu';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import SegmentedControl from '../../components/ui/SegmentedControl';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import ClassBoard from './ClassBoard';
import ClassStudents from './ClassStudents';
import ClassTopics from './ClassTopics';
import JoinLinkPanel from './JoinLinkPanel';
import TaSyncPanel from './TaSyncPanel';
import TaLinkClass from './TaLinkClass';
import { fetchClassInfo, fetchLinkables, taGroups } from './classesApi';
import { deleteClass, fetchClasses, fetchEnrollments, fetchTopicStatuses, fetchTopics } from '../content/contentApi';
import { classEnv as t, classes as ct, errors, nav } from '../../i18n/he';
import styles from './classEnv.module.css';

// The environment of ONE class: students (daily), the board, the topics being learned.
// Rare/administrative things (TeacherApp, delete) live in the "more actions" menu; join link and TeacherApp open
// as one panel above the content. Nothing here is a new capability: every action existed before, in the course page.
export default function TeacherClassBoardPage() {
  const { classId } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const cls = useAsync(() => fetchClassInfo(classId), [classId]);
  const courseId = cls.data?.course_id;
  const classes = useAsync(() => (courseId ? fetchClasses(courseId) : Promise.resolve({ data: null, error: null })), [courseId]);
  const enrolled = useAsync(() => (courseId ? fetchEnrollments(courseId) : Promise.resolve({ data: [], error: null })), [courseId]);
  const topics = useAsync(() => (courseId ? fetchTopics(courseId) : Promise.resolve({ data: [], error: null })), [courseId]);
  const statuses = useAsync(() => (courseId ? fetchTopicStatuses(courseId) : Promise.resolve({ data: [], error: null })), [courseId]);
  const links = useAsync(() => (courseId ? fetchLinkables(courseId) : Promise.resolve({ data: null, error: null })), [courseId]);
  // TeacherApp bridge: only the TeacherApp owner gets groups back; for everyone else the feature stays hidden
  const ta = useAsync(async () => { const { data, error: err } = await taGroups(); return { data: err || !data?.ok ? null : data.groups, error: null }; }, [classId]);
  const [view, setView] = useState('students');
  const [panel, setPanel] = useState(params.get('panel') === 'sync' ? 'sync' : null); // null | 'add' | 'join' | 'sync' | 'talink'
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (cls.status === 'loading') return <LoadingState />;
  if (cls.status === 'error') return <ErrorState message={errors.generic} onRetry={cls.reload} />;
  if (!cls.data) return <ErrorState message={t.notFound} />;

  const c = cls.data;
  const mine = (classes.data ?? []).find((x) => x.id === classId);
  const memberIds = (mine?.members ?? []).map((m) => m.student_id);
  const students = (enrolled.data ?? []).map((e) => e.student).filter(Boolean);
  const group = (ta.data ?? []).find((g) => g.class_id === classId);
  const freeGroups = (ta.data ?? []).filter((g) => !g.class_id);
  const statusMap = new Map((statuses.data ?? []).filter((r) => r.class_id === classId).map((r) => [r.topic_id, r.status]));
  const toggle = (name) => setPanel((p) => (p === name ? null : name));

  const menu = [];
  if (group) menu.push({ label: t.taSync, icon: RefreshCw, onSelect: () => setPanel('sync') });
  else if (freeGroups.length) menu.push({ label: t.taLink, icon: Link2, onSelect: () => setPanel('talink') });
  menu.push({ label: ct.deleteClass, icon: Trash2, danger: true, onSelect: () => setConfirmDelete(true) });

  async function remove() {
    setBusy(true); setError('');
    const { error: err } = await deleteClass(classId);
    setBusy(false);
    if (err) { setConfirmDelete(false); setError(errors.generic); return; }
    navigate('/teacher/classes', { replace: true });
  }

  const reloadMembers = async () => { await classes.reload(); };

  return (
    <>
      <PageHeader title={c.title} subtitle={c.course?.title} back={{ to: '/teacher/classes', label: nav.classes }}
        actions={(
          <>
            <IconButton icon={UserPlus} label={t.addStudent} onClick={() => { setView('students'); toggle('add'); }} />
            <IconButton icon={Link2} label={t.joinLink} onClick={() => toggle('join')} aria-pressed={panel === 'join'} />
            <ActionMenu label={t.moreActions} items={menu} />
          </>
        )} />
      {error && <p role="alert" className={styles.quiet}>{error}</p>}

      {(panel === 'join' || panel === 'sync' || panel === 'talink') && (
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <span>{panel === 'join' ? t.joinLink : panel === 'sync' ? t.taSync : t.taLink}</span>
            <IconButton icon={X} label={t.close} onClick={() => setPanel(null)} />
          </div>
          {panel === 'join' && <JoinLinkPanel classId={classId} hideBoardLink />}
          {panel === 'sync' && group && <TaSyncPanel classId={classId} groupName={group.name} onChanged={reloadMembers}
            onUnlinked={async () => { await ta.reload(); await reloadMembers(); setPanel(null); }} />}
          {panel === 'talink' && <TaLinkClass courseId={courseId} classId={classId} groups={freeGroups}
            onLinked={async () => { await ta.reload(); await reloadMembers(); setPanel('sync'); }} />}
        </div>
      )}

      <SegmentedControl className={styles.views} label={t.views} value={view} onChange={setView}
        options={[{ value: 'students', label: `${t.students} (${memberIds.length})` }, { value: 'board', label: t.board }, { value: 'topics', label: t.topics }]} />

      <div key={view} className="motion-fade-in">
      {view === 'students' && (
        classes.status === 'loading' && !classes.data ? <LoadingState /> : (
          <ClassStudents classId={classId} memberIds={memberIds} students={students} adding={panel === 'add'}
            onCloseAdd={() => setPanel(null)} onChanged={reloadMembers} />
        )
      )}
      {view === 'board' && (
        <ClassBoard classId={classId} isTeacher linkables={links.data ? { ...links.data, topics: topics.data ?? [], statusMap } : null}
          lessonHref={(id) => `/teacher/lessons/${id}`} assignmentHref={(id) => `/teacher/assignments/${id}`} />
      )}
      {view === 'topics' && (topics.data
        ? <ClassTopics classId={classId} topics={topics.data} statuses={statusMap} onChanged={statuses.reload} />
        : <LoadingState />)}
      </div>

      <ConfirmDialog open={confirmDelete} danger busy={busy} title={ct.deleteTitle(c.title)} body={ct.deleteBody(memberIds.length)}
        confirmLabel={ct.deleteConfirm} onCancel={() => setConfirmDelete(false)} onConfirm={remove} />
    </>
  );
}
