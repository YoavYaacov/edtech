import { lazy, Suspense } from 'react';
import { pages } from './routes/lazyPages';
import { Route, Routes } from 'react-router-dom';
import AnimatedRouter from './lib/AnimatedRouter';
import { AuthProvider } from './features/auth/AuthProvider';
import RequireRole from './features/auth/RequireRole';
import RootRedirect from './features/auth/RootRedirect';
import FreshOpenRedirect from './features/auth/FreshOpenRedirect';
import PushBridge from './features/chat/PushBridge';
import LoginPage from './features/auth/LoginPage';
import SetPasswordPage from './features/auth/SetPasswordPage';
import TeacherLayout from './layouts/TeacherLayout';
import StudentLayout from './layouts/StudentLayout';
import TeacherHomePage from './features/dashboard/TeacherHomePage';
import StudentHomePage from './features/dashboard/StudentHomePage';
import SubjectsPage from './features/student/SubjectsPage';
import SubjectMapPage from './features/student/SubjectMapPage';
import LibraryPage from './features/student/LibraryPage';
import StudentsPage from './features/students/StudentsPage';
import CoursesPage from './features/content/CoursesPage';
import CoursePage from './features/content/CoursePage';
import JoinPage from './features/classes/JoinPage';
import { LoadingState } from './components/ui/States';
import DemoBanner from './demo/DemoBanner';
import { useNavHistory } from './lib/navHistory';
import { AppUpdate } from './lib/appUpdate';

function NavHistory() { useNavHistory(); return null; }

// Heavy teacher-only pages (code editor, markdown) load on demand.
const QuestionBankPage = lazy(pages.QuestionBankPage);
const QuestionEditorPage = lazy(pages.QuestionEditorPage);
const ImportsListPage = lazy(pages.ImportsListPage);
const FileImportPage = lazy(pages.FileImportPage);
const NewImportPage = lazy(pages.NewImportPage);
const ImportReviewPage = lazy(pages.ImportReviewPage);
const ImportRunPage = lazy(pages.ImportRunPage);
const AssignmentsPage = lazy(pages.AssignmentsPage);
const AssignmentPage = lazy(pages.AssignmentPage);
const NewAssignmentPage = lazy(pages.NewAssignmentPage);
const LessonsPage = lazy(pages.LessonsPage);
const LessonDetailPage = lazy(pages.LessonDetailPage);
const StudentLessonPage = lazy(pages.StudentLessonPage);
const TeacherClassBoardPage = lazy(pages.TeacherClassBoardPage);
const PrivateStudentPage = lazy(pages.PrivateStudentPage);
const TeacherClassesPage = lazy(pages.TeacherClassesPage);
const StudentBoardPage = lazy(pages.StudentBoardPage);
const WorkspacePage = lazy(pages.WorkspacePage);
const ReviewPage = lazy(pages.ReviewPage);
const ReviewQueuePage = lazy(pages.ReviewQueuePage);
const ChatPage = lazy(pages.ChatPage);
const LiveClassPage = lazy(pages.LiveClassPage);
const TeacherLivePage = lazy(pages.TeacherLivePage);
const StudentLivePage = lazy(pages.StudentLivePage);
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <AuthProvider>
      <AnimatedRouter>
        <DemoBanner />
        <NavHistory />
        <AppUpdate />
        <FreshOpenRedirect />
        <PushBridge />
        <Suspense fallback={<LoadingState fullPage />}>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/set-password" element={<SetPasswordPage />} />
          <Route path="/join/:token" element={<JoinPage />} />

          <Route path="/teacher" element={<RequireRole role="teacher"><TeacherLayout /></RequireRole>}>
            <Route index element={<TeacherHomePage />} />
            <Route path="students" element={<StudentsPage />} />
            <Route path="courses" element={<CoursesPage />} />
            <Route path="courses/:courseId" element={<CoursePage />} />
            <Route path="classes" element={<TeacherClassesPage />} />
            <Route path="classes/:classId" element={<TeacherClassBoardPage />} />
            <Route path="classes/:classId/live" element={<LiveClassPage />} />
            <Route path="live/:lessonId" element={<TeacherLivePage />} />
            <Route path="classes/:classId/:part" element={<TeacherClassBoardPage />} />
            <Route path="private/:studentId" element={<PrivateStudentPage />} />
            <Route path="questions" element={<QuestionBankPage />} />
            <Route path="questions/import" element={<ImportsListPage />} />
            <Route path="questions/import-file" element={<FileImportPage />} />
            <Route path="questions/import/new" element={<NewImportPage />} />
            <Route path="questions/import/:importId" element={<ImportRunPage />} />
            <Route path="questions/import/:importId/review" element={<ImportReviewPage />} />
            <Route path="questions/new" element={<QuestionEditorPage key="new" />} />
            <Route path="questions/:questionId" element={<QuestionEditorPage />} />
            <Route path="lessons" element={<LessonsPage />} />
            <Route path="lessons/:lessonId" element={<LessonDetailPage />} />
            <Route path="assignments" element={<AssignmentsPage />} />
            <Route path="assignments/new" element={<NewAssignmentPage />} />
            <Route path="assignments/:assignmentId" element={<AssignmentPage />} />
            <Route path="assignments/:assignmentId/review" element={<ReviewPage />} />
            <Route path="review" element={<ReviewQueuePage />} />
            <Route path="chat" element={<ChatPage />} />
            <Route path="chat/:threadId" element={<ChatPage />} />
          </Route>

          <Route path="/student" element={<RequireRole role="student"><StudentLayout /></RequireRole>}>
            <Route index element={<StudentHomePage />} />
            <Route path="subjects" element={<SubjectsPage />} />
            <Route path="subjects/:courseId" element={<SubjectMapPage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="board" element={<StudentBoardPage />} />
            <Route path="board/:part" element={<StudentBoardPage />} />
            <Route path="lessons/:lessonId" element={<StudentLessonPage />} />
            <Route path="live/:lessonId" element={<StudentLivePage />} />
            <Route path="assignments/:assignmentId" element={<WorkspacePage />} />
            <Route path="chat" element={<ChatPage />} />
            <Route path="chat/:threadId" element={<ChatPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </AnimatedRouter>
    </AuthProvider>
  );
}
