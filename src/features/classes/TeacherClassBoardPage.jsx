import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowUpDown, ClipboardPlus, Link2, MessageCircle, Radio, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import IconButton from '../../components/ui/IconButton';
import ActionMenu from '../../components/ui/ActionMenu';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import ClassBoard from './ClassBoard';
import ClassStudents from './ClassStudents';
import ClassTopics from './ClassTopics';
import ClassAssignments from './ClassAssignments';
import ClassLinks from './ClassLinks';
import ClassFiles from './ClassFiles';
import ArrangeCards from './ArrangeCards';
import { CARD_KEYS, orderCards } from './classLayout';
import { listClassFiles } from './classFilesApi';
import { AssignmentsCard, BoardCard, FilesCard, LinksCard, ProgressCard, StudentsCard } from './ClassCards';
import TaSyncPanel from './TaSyncPanel';
import TaLinkClass from './TaLinkClass';
import { fetchClassAssignments, fetchClassInfo, fetchLinkables, fetchPersonalAssignments, listClassLinks, listPosts, setClassLayout, taGroups } from './classesApi';
import { fetchStudentCourses } from '../students/studentsApi';
import { boardPreview, classAssignments, topicProgress } from './classOverview';
import { deleteClass, fetchClasses, fetchEnrollments, fetchTopicStatuses, fetchTopics } from '../content/contentApi';
import { chat as chatT, classEnv as t, classes as ct, errors, nav, privateStudent as pt } from '../../i18n/he';
import styles from './classEnv.module.css';
import page from './classPage.module.css';
import { forClass, useLiveRefresh, useLiveTopics } from '../../lib/live';
import { ClassLiveNow } from '../live/LiveNow';
import { live as liveT } from '../../i18n/he';

// Default order (✅ Yoav 14.12, 2ג): assignments, board, progress, links, files, students. The teacher can change it
// per class (C4, D26); the class's students see the same order.
const PARTS = CARD_KEYS;
const none = (data) => Promise.resolve({ data, error: null });

// The environment of ONE class: one page of short cards; each card opens its component on its own screen
// (/teacher/classes/:classId/:part). Rare/administrative things (TeacherApp, delete) stay in the "more actions" menu.
// A private student's personal class (M12, kind 'personal') uses the same page: titled with the student's name, no
// students card, no join link or TeacherApp, and the student's other courses as chips to switch between.
const PERSONAL_PARTS = PARTS.filter((k) => k !== 'students');

export default function TeacherClassBoardPage() {
  const { classId, part: rawPart } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const location = useLocation();
  // files picked by the files card's upload shortcut: taken once, then dropped from history so a reload does not upload them again
  const [pickedFiles, setPickedFiles] = useState(() => location.state?.upload ?? null);
  useEffect(() => {
    if (!location.state?.upload) return;
    setPickedFiles(location.state.upload);
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location, navigate]);
  const cls = useAsync(() => fetchClassInfo(classId), [classId]);
  const courseId = cls.data?.course_id;
  const personalId = cls.data?.kind === 'personal' ? cls.data.personal_student_id : null;
  const parts = personalId ? PERSONAL_PARTS : PARTS;
  const part = parts.includes(rawPart) ? rawPart : null;
  const classes = useAsync(() => (courseId ? fetchClasses(courseId, { includePersonal: true }) : none(null)), [courseId]);
  const enrolled = useAsync(() => (courseId ? fetchEnrollments(courseId) : none([])), [courseId]);
  const topics = useAsync(() => (courseId ? fetchTopics(courseId) : none([])), [courseId]);
  const statuses = useAsync(() => (courseId ? fetchTopicStatuses(courseId) : none([])), [courseId]);
  // a regular class links only its own assignments; a private student's page keeps the course list (given one by one)
  const links = useAsync(() => (courseId && part === 'board' ? fetchLinkables(courseId, personalId ? null : classId) : none(null)), [courseId, classId, personalId, part]);
  // a private student's assignments: every assignment given to the student in this course, however it was given
  const asg = useAsync(() => (!cls.data || !(!part || part === 'assignments') ? none(null)
    : personalId ? fetchPersonalAssignments(personalId, courseId) : fetchClassAssignments(classId)), [classId, part, personalId, courseId, cls.data]);
  const studentCourses = useAsync(() => (personalId ? fetchStudentCourses([personalId]) : none([])), [personalId]);
  const posts = useAsync(() => (!part ? listPosts(classId) : none(null)), [classId, part]);
  const linkList = useAsync(() => (!part ? listClassLinks(classId) : none(null)), [classId, part]);
  const fileList = useAsync(() => (!part ? listClassFiles(classId) : none(null)), [classId, part]);
  // TeacherApp bridge: only the TeacherApp owner gets groups back; for everyone else the feature stays hidden
  const ta = useAsync(async () => { if (personalId !== null || !cls.data) return { data: null, error: null }; const { data, error: err } = await taGroups(); return { data: err || !data?.ok ? null : data.groups, error: null }; }, [classId, personalId, cls.data]);
  // live updates (M20): this class's channel stays joined while the page is open (a private student's page too), and
  // each card is read again when its part changes
  useLiveTopics([`c:${classId}`]);
  const thisClass = forClass(classId);
  useLiveRefresh(['roster', 'classes'], () => { classes.reload(); enrolled.reload(); }, { filter: (e) => e.k === 'classes' || thisClass(e) });
  useLiveRefresh(['topics'], statuses.reload, { filter: thisClass });
  useLiveRefresh(['asg', 'progress'], asg.reload, { delay: 500 });
  useLiveRefresh(['board'], posts.reload, { filter: thisClass, enabled: !part });
  useLiveRefresh(['links'], linkList.reload, { filter: thisClass, enabled: !part });
  useLiveRefresh(['files'], fileList.reload, { filter: thisClass, enabled: !part });
  const [panel, setPanel] = useState(params.get('panel') === 'sync' ? 'sync' : null); // null | 'sync' | 'talink' | 'arrange'
  const [layout, setLayout] = useState(undefined); // undefined = as loaded with the class; null = default order
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(params.get('add') === '1');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const mine = (classes.data ?? []).find((x) => x.id === classId);
  const memberIds = useMemo(() => (mine?.members ?? []).map((m) => m.student_id), [mine]);
  const statusMap = useMemo(() => new Map((statuses.data ?? []).filter((r) => r.class_id === classId).map((r) => [r.topic_id, r.status])), [statuses.data, classId]);
  const rows = useMemo(() => classAssignments(asg.data ?? undefined, memberIds), [asg.data, memberIds]);

  if (cls.status === 'loading') return <LoadingState />;
  if (cls.status === 'error') return <ErrorState message={errors.generic} onRetry={cls.reload} />;
  if (!cls.data) return <ErrorState message={t.notFound} />;

  const c = cls.data;
  const base = `/teacher/classes/${classId}`;
  const students = (enrolled.data ?? []).map((e) => e.student).filter(Boolean);
  const nameOf = (id) => students.find((s) => s.id === id)?.full_name;
  const group = (ta.data ?? []).find((g) => g.class_id === classId);
  const freeGroups = (ta.data ?? []).filter((g) => !g.class_id);
  // the members query only starts once the class (and its course) is known: until it answers, counts would read 0 of 0
  const membersLoading = !classes.data && classes.status !== 'error';
  const toggle = (name) => setPanel((p) => (p === name ? null : name));

  const menu = [];
  if (personalId) { /* a personal class has no TeacherApp group and is not deleted from here */ } else if (group) menu.push({ label: t.taSync, icon: RefreshCw, onSelect: () => setPanel('sync') });
  else if (freeGroups.length) menu.push({ label: t.taLink, icon: Link2, onSelect: () => setPanel('talink') });
  if (!personalId) menu.push({ label: ct.deleteClass, icon: Trash2, danger: true, onSelect: () => setConfirmDelete(true) });
  const otherCourses = personalId ? (studentCourses.data ?? []).map((r) => r.course).filter((x) => x && !x.is_archived) : [];

  async function remove() {
    setBusy(true); setError('');
    const { error: err } = await deleteClass(classId);
    setBusy(false);
    if (err) { setConfirmDelete(false); setError(errors.generic); return; }
    navigate('/teacher/classes', { replace: true });
  }
  const reloadMembers = async () => { await classes.reload(); };

  const order = orderCards(layout === undefined ? c.layout : layout, parts);
  async function saveOrder(next) {
    const before = layout === undefined ? (c.layout ?? null) : layout;
    setLayout(next); setSaving(true); setError('');
    const { data, error: err } = await setClassLayout(classId, next);
    setSaving(false);
    if (err || !data?.ok) { setLayout(before); setError(t.arrangeFailed); }
  }

  const header = part
    ? (
      <PageHeader title={t.cards[part]} subtitle={c.course?.title} back={{ to: base, label: c.title }}
        actions={part === 'students' ? <IconButton icon={UserPlus} label={t.addStudent} aria-pressed={adding} onClick={() => setAdding((a) => !a)} /> : null} />
    )
    : (
      <PageHeader title={c.title} subtitle={personalId ? `${pt.badge} · ${c.course?.title ?? ''}` : c.course?.title}
        back={personalId ? { to: '/teacher', label: nav.teacherHome } : { to: '/teacher/classes', label: nav.classes }}
        actions={(
          <>
            {personalId && <IconButton icon={ClipboardPlus} label={pt.newAssignment} to={`/teacher/assignments/new?course=${courseId}&student=${personalId}`} />}
            <IconButton icon={Radio} label={liveT.open} to={`${base}/live`} data-testid="class-live" />
            <IconButton icon={MessageCircle} label={personalId ? chatT.personalWith(c.title) : chatT.classChat}
              to={personalId ? `/teacher/chat?person=${personalId}` : `/teacher/chat?class=${classId}`} />
            <IconButton icon={ArrowUpDown} label={t.arrange} onClick={() => toggle('arrange')} aria-pressed={panel === 'arrange'} />
            {menu.length > 0 && <ActionMenu label={t.moreActions} items={menu} />}
          </>
        )} />
    );

  return (
    <>
      {header}
      {error && <p role="alert" className={styles.quiet}>{error}</p>}
      {!part && otherCourses.length > 1 && (
        <ul className={`${page.chips} ${page.courseChips}`} aria-label={pt.courses}>
          {otherCourses.map((x) => (
            <li key={x.id}>
              {x.id === courseId ? <span className={page.chip} aria-current="page">{x.title}</span>
                : <Link className={`${page.chip} ${page.linkChip}`} to={`/teacher/private/${personalId}?course=${x.id}`}>{x.title}</Link>}
            </li>
          ))}
        </ul>
      )}

      {!part && <ClassLiveNow classId={classId} role="teacher" />}
      {!part && panel && (
        <div className={`${styles.panel} ${panel === 'arrange' ? page.panelNarrow : ''}`}>
          <div className={styles.panelHead}>
            <span>{{ sync: t.taSync, talink: t.taLink, arrange: t.arrange }[panel]}</span>
            <IconButton icon={X} label={panel === 'arrange' ? t.arrangeDone : t.close} onClick={() => setPanel(null)} />
          </div>
          {panel === 'arrange' && <ArrangeCards order={order} onChange={saveOrder} busy={saving} />}
          {panel === 'sync' && group && <TaSyncPanel classId={classId} groupName={group.name} onChanged={reloadMembers}
            onUnlinked={async () => { await ta.reload(); await reloadMembers(); setPanel(null); }} />}
          {panel === 'talink' && <TaLinkClass courseId={courseId} classId={classId} groups={freeGroups}
            onLinked={async () => { await ta.reload(); await reloadMembers(); setPanel('sync'); }} />}
        </div>
      )}

      {!part && (
        <div className={page.grid}>
          {order.map((key) => {
            switch (key) {
              case 'assignments': return <AssignmentsCard key={key} base={base} rows={rows} loading={asg.status === 'loading' || membersLoading} />;
              case 'board': return <BoardCard key={key} base={base} posts={boardPreview(posts.data ?? [])} loading={posts.status === 'loading'} />;
              case 'progress': return <ProgressCard key={key} base={base} progress={topicProgress(topics.data ?? [], statusMap)} loading={topics.status === 'loading'} />;
              case 'links': return <LinksCard key={key} base={base} links={linkList.data} loading={linkList.status === 'loading'} canAdd />;
              case 'files': return <FilesCard key={key} base={base} files={fileList.data} loading={fileList.status === 'loading'} canAdd />;
              case 'students': return <StudentsCard key={key} base={base} names={memberIds.map(nameOf).filter(Boolean)} loading={membersLoading} />;
              default: return null;
            }
          })}
        </div>
      )}

      {part && (
        <div>
          {part === 'assignments' && (asg.status === 'loading' || membersLoading ? <LoadingState />
            : asg.status === 'error' ? <ErrorState message={errors.generic} onRetry={asg.reload} />
              : <ClassAssignments classId={classId} rows={rows} />)}
          {part === 'board' && (
            <ClassBoard classId={classId} isTeacher startCreating={params.get('new') === '1'}
              linkables={links.data ? { ...links.data, topics: topics.data ?? [], statusMap } : null}
              lessonHref={(id) => `/teacher/lessons/${id}`} assignmentHref={(id) => `/teacher/assignments/${id}`} />
          )}
          {part === 'progress' && (topics.data
            ? <ClassTopics classId={classId} topics={topics.data} statuses={statusMap} onChanged={statuses.reload} />
            : <LoadingState />)}
          {part === 'links' && <ClassLinks classId={classId} isTeacher startAdding={params.get('new') === '1'} />}
          {part === 'files' && <ClassFiles classId={classId} isTeacher initialFiles={pickedFiles} />}
          {part === 'students' && (membersLoading ? <LoadingState /> : (
            <ClassStudents classId={classId} memberIds={memberIds} students={students} adding={adding}
              onCloseAdd={() => setAdding(false)} onChanged={reloadMembers} />
          ))}
        </div>
      )}

      <ConfirmDialog open={confirmDelete} danger busy={busy} title={ct.deleteTitle(c.title)} body={ct.deleteBody(memberIds.length)}
        confirmLabel={ct.deleteConfirm} onCancel={() => setConfirmDelete(false)} onConfirm={remove} />
    </>
  );
}
