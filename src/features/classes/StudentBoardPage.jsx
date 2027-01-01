import { useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { BookOpen, MessageCircle } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import IconButton from '../../components/ui/IconButton';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import ClassBoard from './ClassBoard';
import { FilesCard, LinksCard, ProgressCard } from './ClassCards';
import ClassLinks from './ClassLinks';
import ClassFiles from './ClassFiles';
import { listClassFiles } from './classFilesApi';
import { MyAssignments, MyAssignmentsCard, MyBoardCard } from './StudentClassCards';
import { useActiveCourse, useAdoptCourse } from '../student/ActiveCourse';
import { fetchClassLayout, fetchMyClasses, listClassLinks, listPosts } from './classesApi';
import { orderCards } from './classLayout';
import { boardPreview, readSeen, studentAssignments, topicProgress } from './classOverview';
import { fetchMyAssignments } from '../workspace/workspaceApi';
import { fetchSubjectMap } from '../student/studentApi';
import { chat as chatT, classEnv as t, errors, studentHome as homeT } from '../../i18n/he';
import page from './classPage.module.css';
import { forClass, useLiveRefresh } from '../../lib/live';
import { ClassLiveNow, LiveNowBar, StudentLiveHistory } from '../live/LiveNow';
import { fetchLiveList } from '../live/liveApi';
import { live as liveT } from '../../i18n/he';

// The student's class page, which is also the student's home (/student): the same cards as the teacher's, in the order
// the teacher set for the class (C4, D26; default ✅ Yoav 14.12, 1ב + 2ג), showing the student's own view. No classmates card.
// "Progress in the material" opens the subject's topic map. A course with no class (enrolled only) gets the same page
// with the student's assignments and progress only (no board, links or files: those belong to a class).
const PARTS = ['assignments', 'board', 'links', 'files', 'live'];
const CARDS = ['assignments', 'board', 'progress', 'links', 'files'];
const NO_CLASS_CARDS = ['assignments', 'progress'];
// The student's page always opens with the board, whatever order the teacher set; the live lesson's join bar sits above
// everything (Yoav 31.12: "תמיד לוח לפני השאר. תמיד הצטרפות לשיעור החי לפני הכל"). The rest keeps the teacher's order.
export const boardFirst = (keys) => (keys.includes('board') ? ['board', ...keys.filter((k) => k !== 'board')] : keys);
const BASE = '/student/board';
const HOME = '/student';

// The student's home: the class page of the active course.
export function StudentClassHome() {
  return <StudentBoardPage home />;
}

export default function StudentBoardPage({ home = false }) {
  const mine = useAsync(() => fetchMyClasses(), []);
  useLiveRefresh(['classes'], mine.reload); // live updates (M20)
  const { active } = useActiveCourse();
  const { part: rawPart } = useParams();
  const [params] = useSearchParams();
  useAdoptCourse(params.get('course')); // a board notification opens the class of its own course
  if (mine.status === 'loading') return <LoadingState />;
  if (mine.status === 'error') return <ErrorState message={errors.generic} onRetry={mine.reload} />;
  if (!home && !rawPart) return <Navigate to={HOME} replace />; // the class page now lives on the home address
  const courseId = params.get('course') || active?.id; // a notification's course wins until it becomes the active one
  const classes = (mine.data ?? []).filter((c) => !courseId || c.course_id === courseId); // the class belongs to the active course
  if (classes.length === 0) {
    if (!courseId || !active) return <EmptyState icon={BookOpen} tone="mint" title={homeT.noSubjectsTitle} body={homeT.noSubjectsBody} />;
    if (rawPart && rawPart !== 'assignments') return <Navigate to={HOME} replace />; // no class here: only the student's own assignments
    const own = { class_id: null, course_id: active.id, course_title: active.title, class_title: active.title, kind: 'none' };
    return <ClassPage key={`none-${active.id}`} cls={own} />;
  }
  const current = classes[0];
  return <ClassPage key={current.class_id} cls={current} />;
}

function ClassPage({ cls }) {
  const { part: rawPart } = useParams();
  const part = PARTS.includes(rawPart) ? rawPart : null;
  const courseId = cls.course_id;
  const noClass = !cls.class_id;
  const skip = part || noClass; // a part screen reads its own data; a course with no class has no board, links, files or layout
  const posts = useAsync(() => (skip ? Promise.resolve({ data: [], error: null }) : listPosts(cls.class_id)), [cls.class_id, part]);
  const asg = useAsync(() => fetchMyAssignments(), []);
  const linkList = useAsync(() => (skip ? Promise.resolve({ data: null, error: null }) : listClassLinks(cls.class_id)), [cls.class_id, part]);
  const fileList = useAsync(() => (skip ? Promise.resolve({ data: null, error: null }) : listClassFiles(cls.class_id)), [cls.class_id, part]);
  const layout = useAsync(() => (skip ? Promise.resolve({ data: null, error: null }) : fetchClassLayout(cls.class_id)), [cls.class_id, part]);
  const map = useAsync(() => (part ? Promise.resolve({ data: null, error: null }) : fetchSubjectMap(courseId)), [courseId, part]);
  const [seen] = useState(() => readSeen(cls.class_id)); // read once; the board itself marks the visit
  // live updates (M20): each card is read again when its part changes (the part pages refresh themselves)
  const mineOnly = forClass(cls.class_id);
  useLiveRefresh(['board'], posts.reload, { filter: mineOnly, enabled: !part });
  useLiveRefresh(['asg'], asg.reload);
  useLiveRefresh(['links'], linkList.reload, { filter: mineOnly, enabled: !part });
  useLiveRefresh(['files'], fileList.reload, { filter: mineOnly, enabled: !part });
  useLiveRefresh(['layout'], layout.reload, { filter: mineOnly, enabled: !part });
  useLiveRefresh(['topics', 'lessons'], map.reload, { enabled: !part });

  if (rawPart && !part) return <Navigate to={HOME} replace />;
  // a private student's personal page (M12) is titled for the student, not with the class's name (which is the student's own)
  const pageTitle = cls.kind === 'personal' ? t.personalTitle : cls.class_title;
  const subtitle = noClass ? undefined : cls.course_title;
  const rows = studentAssignments(asg.data ?? [], courseId);

  if (part) {
    return (
      <>
        <PageHeader title={part === 'live' ? liveT.previous : t.cards[part]} subtitle={subtitle} back={{ to: HOME, label: pageTitle }} />
        <div>
          {part === 'assignments' && (asg.status === 'loading' ? <LoadingState />
            : asg.status === 'error' ? <ErrorState message={errors.generic} onRetry={asg.reload} />
              : <MyAssignments classId={cls.class_id} rows={rows} />)}
          {part === 'board' && (
            <ClassBoard classId={cls.class_id}
              lessonHref={(id) => `/student/lessons/${id}`} assignmentHref={(id) => `/student/assignments/${id}`} />
          )}
          {part === 'links' && <ClassLinks classId={cls.class_id} />}
          {part === 'files' && <ClassFiles classId={cls.class_id} />}
          {part === 'live' && <StudentLiveHistory classId={cls.class_id} />}
        </div>
      </>
    );
  }

  const progress = map.data ? topicProgress(map.data.topics ?? [], map.data.statuses ?? new Map()) : null;
  return (
    <>
      <PageHeader title={pageTitle} subtitle={subtitle}
        actions={<IconButton icon={MessageCircle} label={cls.kind === 'class' || !cls.kind ? chatT.classChat : chatT.withTeacher}
          to={cls.kind === 'class' || !cls.kind ? `/student/chat?class=${cls.class_id}` : '/student/chat'} />} />
      {!noClass && <ClassLiveNow classId={cls.class_id} role="student" />}
      <OtherLiveNow courseId={courseId} />
      <div className={page.grid}>
        {(noClass ? NO_CLASS_CARDS : boardFirst(orderCards(layout.data?.layout, CARDS))).map((key) => {
          switch (key) {
            case 'assignments': return <MyAssignmentsCard key={key} base={BASE} rows={rows} loading={asg.status === 'loading'} />;
            case 'board': return <MyBoardCard key={key} base={BASE} posts={boardPreview(posts.data ?? [])} seen={seen} loading={posts.status === 'loading'} />;
            case 'progress': return (
              <ProgressCard key={key} href={`/student/subjects/${courseId}`} progress={progress ?? topicProgress([], new Map())}
                loading={map.status === 'loading'} />
            );
            case 'links': return <LinksCard key={key} base={BASE} links={linkList.data} loading={linkList.status === 'loading'} />;
            case 'files': return <FilesCard key={key} base={BASE} files={fileList.data} loading={fileList.status === 'loading'} />;
            default: return null;
          }
        })}
      </div>
    </>
  );
}

// A live lesson open right now in a class of another of the student's courses: the home page is per course, so without
// this a lesson in the other subject would go unnoticed until the student switches tabs.
function OtherLiveNow({ courseId }) {
  const q = useAsync(async () => {
    const { data, error } = await fetchMyClasses();
    if (error) return { data: [], error: null };
    const others = (data ?? []).filter((c) => c.course_id !== courseId);
    const lists = await Promise.all(others.map((c) => fetchLiveList(c.class_id)
      .then((r) => (r.data ?? []).filter((l) => l.status === 'live' || l.status === 'paused')
        // the subject's name goes with the title, so the student knows which tab the lesson belongs to
        .map((l) => ({ ...l, title: `${liveT.title(l.title)} · ${c.course_title}` })))));
    return { data: lists.flat(), error: null };
  }, [courseId]);
  useLiveRefresh(['live', 'classes'], q.reload);
  return (q.data ?? []).map((l) => <LiveNowBar key={l.id} lesson={l} href={`/student/live/${l.id}`} />);
}
