// Lazy route chunks live here (not in App.jsx) so the shell can PRELOAD a screen the moment the user points at its menu item,
// instead of waiting for the click to finish the download. React.lazy and preload share the same module promise.
export const pages = {
  QuestionBankPage: () => import('../features/questions/QuestionBankPage'),
  QuestionEditorPage: () => import('../features/questions/QuestionEditorPage'),
  ImportsListPage: () => import('../features/imports/ImportsListPage'),
  FileImportPage: () => import('../features/questionImport/FileImportPage'),
  NewImportPage: () => import('../features/imports/NewImportPage'),
  ImportReviewPage: () => import('../features/imports/ImportReviewPage'),
  ImportRunPage: () => import('../features/imports/ImportRunPage'),
  AssignmentsPage: () => import('../features/assignments/AssignmentsPage'),
  AssignmentPage: () => import('../features/assignments/AssignmentPage'),
  NewAssignmentPage: () => import('../features/assignments/new/NewAssignmentPage'),
  LessonsPage: () => import('../features/lessons/LessonsPage'),
  LessonDetailPage: () => import('../features/lessons/LessonDetailPage'),
  StudentLessonPage: () => import('../features/lessons/StudentLessonPage'),
  TeacherClassBoardPage: () => import('../features/classes/TeacherClassBoardPage'),
  PrivateStudentPage: () => import('../features/private/PrivateStudentPage'),
  TeacherClassesPage: () => import('../features/classes/TeacherClassesPage'),
  StudentBoardPage: () => import('../features/classes/StudentBoardPage'),
  WorkspacePage: () => import('../features/workspace/WorkspacePage'),
  ReviewPage: () => import('../features/review/ReviewPage'),
  ReviewQueuePage: () => import('../features/review/ReviewQueuePage'),
  ChatPage: () => import('../features/chat/ChatPage'),
  LiveClassPage: () => import('../features/live/LiveClassPage'),
  TeacherLivePage: () => import('../features/live/TeacherLivePage'),
  StudentLivePage: () => import('../features/live/StudentLivePage'),
};

const byPath = {
  '/teacher/questions': 'QuestionBankPage',
  '/teacher/lessons': 'LessonsPage',
  '/teacher/assignments': 'AssignmentsPage',
  '/teacher/classes': 'TeacherClassesPage',
  '/teacher/review': 'ReviewQueuePage',
  '/student/board': 'StudentBoardPage',
  '/teacher/chat': 'ChatPage',
  '/student/chat': 'ChatPage',
};

// Start downloading the chunk behind a menu target. Safe to call many times; never throws.
export function preloadPath(path) {
  const name = byPath[path];
  if (name) pages[name]().catch(() => {});
}

// After the first paint, fetch the main menu screens in idle time (small chunks) so first visits feel instant.
export function preloadMenuScreens() {
  const run = () => Object.keys(byPath).forEach(preloadPath);
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 4000 }); else setTimeout(run, 2000);
}

// Which lazy chunk a route needs (by pathname). Used by the animated router: a slide waits a moment for the chunk, so the
// new screen is not captured as an empty placeholder.
const routeChunks = [
  [/^\/teacher\/questions\/import-file$/, 'FileImportPage'],
  [/^\/teacher\/questions\/import\/new$/, 'NewImportPage'],
  [/^\/teacher\/questions\/import\/[^/]+\/review$/, 'ImportReviewPage'],
  [/^\/teacher\/questions\/import\/[^/]+$/, 'ImportRunPage'],
  [/^\/teacher\/questions\/import$/, 'ImportsListPage'],
  [/^\/teacher\/questions$/, 'QuestionBankPage'],
  [/^\/teacher\/questions\/[^/]+$/, 'QuestionEditorPage'],
  [/^\/teacher\/assignments\/new$/, 'NewAssignmentPage'],
  [/^\/teacher\/assignments\/[^/]+\/review$/, 'ReviewPage'],
  [/^\/teacher\/assignments\/[^/]+$/, 'AssignmentPage'],
  [/^\/teacher\/assignments$/, 'AssignmentsPage'],
  [/^\/teacher\/lessons\/[^/]+$/, 'LessonDetailPage'],
  [/^\/teacher\/lessons$/, 'LessonsPage'],
  [/^\/teacher\/classes\/[^/]+\/live$/, 'LiveClassPage'],
  [/^\/teacher\/live\/[^/]+$/, 'TeacherLivePage'],
  [/^\/student\/live\/[^/]+$/, 'StudentLivePage'],
  [/^\/teacher\/classes\/[^/]+(\/[^/]+)?$/, 'TeacherClassBoardPage'],
  [/^\/teacher\/classes$/, 'TeacherClassesPage'],
  [/^\/teacher\/private\/[^/]+$/, 'PrivateStudentPage'],
  [/^\/teacher\/review$/, 'ReviewQueuePage'],
  [/^\/student\/board(\/[^/]+)?$/, 'StudentBoardPage'],
  [/^\/student\/lessons\/[^/]+$/, 'StudentLessonPage'],
  [/^\/student\/assignments\/[^/]+$/, 'WorkspacePage'],
];

// Resolves when the chunk behind `pathname` is loaded (at once for screens that are not lazy). Never rejects.
export function preloadRoute(pathname) {
  const hit = routeChunks.find(([re]) => re.test(pathname));
  return hit ? pages[hit[1]]().then(() => undefined, () => undefined) : Promise.resolve();
}
