import { useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import IconButton from '../../components/ui/IconButton';
import { ErrorState, LoadingState } from '../../components/ui/States';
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
import { chat as chatT, classEnv as t, errors } from '../../i18n/he';
import page from './classPage.module.css';
import { forClass, useLiveRefresh } from '../../lib/live';
import { ClassLiveNow, StudentLiveHistory } from '../live/LiveNow';
import { live as liveT } from '../../i18n/he';

// The student's class page: the same cards as the teacher's, in the order the teacher set for the class (C4, D26;
// default ✅ Yoav 14.12, 1ב + 2ג), showing the student's own view. No classmates card. "Progress in the material" opens the subject's topic map.
const PARTS = ['assignments', 'board', 'links', 'files', 'live'];
const CARDS = ['assignments', 'board', 'progress', 'links', 'files'];
const BASE = '/student/board';

export default function StudentBoardPage() {
  const mine = useAsync(() => fetchMyClasses(), []);
  useLiveRefresh(['classes'], mine.reload); // live updates (M20)
  const { active } = useActiveCourse();
  const [params] = useSearchParams();
  useAdoptCourse(params.get('course')); // a board notification opens the class of its own course
  if (mine.status === 'loading') return <LoadingState />;
  if (mine.status === 'error') return <ErrorState message={errors.generic} onRetry={mine.reload} />;
  const courseId = params.get('course') || active?.id; // a notification's course wins until it becomes the active one
  const classes = (mine.data ?? []).filter((c) => !courseId || c.course_id === courseId); // the class belongs to the active course
  if (classes.length === 0) return <Navigate to="/student" replace />; // no class in this course: there is no class page
  const current = classes[0];
  return <ClassPage key={current.class_id} cls={current} />;
}

function ClassPage({ cls }) {
  const { part: rawPart } = useParams();
  const part = PARTS.includes(rawPart) ? rawPart : null;
  const courseId = cls.course_id;
  const posts = useAsync(() => (part ? Promise.resolve({ data: [], error: null }) : listPosts(cls.class_id)), [cls.class_id, part]);
  const asg = useAsync(() => fetchMyAssignments(), []);
  const linkList = useAsync(() => (part ? Promise.resolve({ data: null, error: null }) : listClassLinks(cls.class_id)), [cls.class_id, part]);
  const fileList = useAsync(() => (part ? Promise.resolve({ data: null, error: null }) : listClassFiles(cls.class_id)), [cls.class_id, part]);
  const layout = useAsync(() => (part ? Promise.resolve({ data: null, error: null }) : fetchClassLayout(cls.class_id)), [cls.class_id, part]);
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

  if (rawPart && !part) return <Navigate to={BASE} replace />;
  // a private student's personal page (M12) is titled for the student, not with the class's name (which is the student's own)
  const pageTitle = cls.kind === 'personal' ? t.personalTitle : cls.class_title;
  const rows = studentAssignments(asg.data ?? [], courseId);

  if (part) {
    return (
      <>
        <PageHeader title={part === 'live' ? liveT.previous : t.cards[part]} subtitle={cls.course_title} back={{ to: BASE, label: pageTitle }} />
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
      <PageHeader title={pageTitle} subtitle={cls.course_title}
        actions={<IconButton icon={MessageCircle} label={cls.kind === 'personal' ? chatT.withTeacher : chatT.classChat}
          to={cls.kind === 'personal' ? '/student/chat' : `/student/chat?class=${cls.class_id}`} />} />
      <ClassLiveNow classId={cls.class_id} role="student" />
      <div className={page.grid}>
        {orderCards(layout.data?.layout, CARDS).map((key) => {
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
