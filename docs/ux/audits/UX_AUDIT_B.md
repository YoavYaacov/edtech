# Hevanti — Comprehensive UX Audit
**ביקורת חוויית משתמש מקיפה למערכת "הבנתי" (Hevanti)**

---

## פרק א — תקציר מנהלים

מערכת **"הבנתי" (Hevanti)** היא פלטפורמת EdTech עשירה בפונקציונליות המשרתת מורים ותלמידים (בעיקר במקצועות מדעי המחשב ומתמטיקה, עם תמיכה בשפות תכנות מרובות, נוסחאות LaTeX/MathLive, שיעורונים אינטראקטיביים, ייבוא שאלות מ־PDF באמצעות AI, בדיקת הגשות בסיוע AI וסנכרון מול TeacherApp). ניתוח הקוד המלא מעלה תמונה ברורה של מוצר שנבנה בתשומת לב הנדסית ניכרת לחלק מפרטי היסוד, אך צמח בשכבות מהירות שיצרו **פערים מבניים חמורים בחוויית המשתמש** — הן בצד המורה והן בצד התלמיד.

### מה עובד היטב במערכת
* **תשתית טיפוגרפיה, RTL וניגודיות טקסט (`tokens.css`, `global.css`, `Markdown.module.css`):** הגדרת `lang="he" dir="rtl"`, בידוד דו־כיווני (`unicode-bidi: isolate` / `plaintext`) לנוסחאות KaTeX ולקוד, ושימוש במשפחות צבעים עמוקות (`-700`) על רקעים פסטליים (`-50`) מאפשרים לכל זוגות הטקסט־רקע המרכזיים לעמוד ב־WCAG 2.2 AA (4.65:1 עד 13.61:1).
* **איכות מיקרו־רכיבים ממוקדים:** רכיב `SegmentedControl` מממש `radiogroup` תקני עם `roving tabindex`, חיצים מודעי־RTL והרחבת אזור לחיצה ל־44px; מנגנון `useAutosave` כולל debounce, מניעת בקשות מקבילות וניסיון חוזר; מחיקת תלמיד (`DeleteStudentDialog`) ומחיקת קורס/נושא (`useSafeDelete`) מוגנות היטב מפני טעויות בלתי הפיכות; תמיכה ב־`prefers-reduced-motion` קיימת ברמת `global.css` וברכיבים מרכזיים.
* **עקרון "AI מציע, המורה מחליט":** בתהליכי הצעת משוב (`AiSuggestionCard`), יצירת וריאנטים (`VariantsPanel`) וייבוא מ־PDF (`ImportReviewPage`), השליטה נשארת בידי המורה עם אפשרות ביטול (Undo) והשוואה למקור.

### מה פוגע משמעותית בחוויית המשתמש
1. **קריסת הניווט בנייד למורים (`UX-001`):** סרגל הטאבים התחתון (`AppShell.jsx`) דוחס את כל **8** פריטי הניווט של המורה לשורה אופקית אחת (`flex: 1`) ללא גלילה או תפריט "עוד" — מה שמצמצם כל טאב לכ־40–47px במסכי 320–375px וגורם לשבירת שורות וחפיפה.
2. **איבוד מצב, הבהובים ומחיקת תור עבודה ברענון (`UX-002`, `UX-003`, `UX-004`):** תבנית `useAsync` מחליפה את הסטטוס ל־`loading` בכל `reload()`. בדפים קריטיים הדבר גורם למחיקת תור העלאת שיעורונים בעת שמירת שיעורון אחד (`LessonsPage`), לקיפול תגובות פתוחות ואיפוס מסך בלוח הכיתה (`ClassBoard`), ולניתוק והרכבה מחדש (unmount/remount) של פאנל בחירת התלמידים במטלה בכל סימון צ'קבוקס (`AssignmentPage`).
3. **ארכיטקטורת מידע מפורקת לניהול כיתות, רשימות תלמידים וייבוא PDF (`UX-005`, `UX-006`, `UX-007`):** מסך "כיתות" (`/teacher/classes`) אינו מאפשר ליצור כיתה, לנהל קישור הצטרפות, להעלות רשימת תלמידים או לחבר TeacherApp — כל אלו קבורים תחת קורס → אקורדיון כיתות סגור כברירת מחדל → כפתור "קישור הצטרפות" (שבתוכו מוחבא `RosterPanel`). בנוסף, מסך רשימת הייבואים (`/teacher/questions/import`) **אינו נגיש ישירות** משום תפריט ניווט או ממאגר השאלות.
4. **פערים בסביבת הלמידה של התלמיד (`UX-008`, `UX-009`, `UX-010`, `UX-011`):** בסביבת התרגול (`WorkspacePage`) קיימת סכנת מרוץ בשמירה האוטומטית בעת הגשת מטלה לאחר מעבר בין שאלות; לתלמיד בשאלות טקסט/מתמטיקה אין עורך נוסחאות (`MathPanel` זמין רק למורה!) ואין כפתור איפוס לקוד התחלתי; הוראות המטלה מקופלות כברירת מחדל; וכאשר כפתור ההגשה חסום, לא מצוין אילו שאלות טרם נענו.
5. **חסמי נגישות ובטיחות פעולות (`UX-012`–`UX-019`):** כפתור יציאה מיידית ללא אישור בצמוד לפעמון ההתראות בנייד, מחיקות מיידיות ללא אישור (`VariantsPanel`, הסרת תלמיד מקורס/כיתה/רשימה, מחיקת תגובה, ארכוב/שחזור שיעורון), כפתור שחזור גיבוי שאינו נגיש במקלדת (`input hidden`), `<main>` מקונן ב־`WorkspacePage`, אייקון "וי" ירוק בהודעת שגיאה ב־`Toast`, וניגודיות גבולות שדות של 1.26:1 (מתחת ל־3:1 ב־WCAG 2.2).

### תחומים הדורשים טיפול דחוף (P0)
* תיקון באג מחיקת התור ב־`LessonsPage` וניתוק הפאנלים ב־`AssignmentPage` ו־`ClassBoard` (מעבר ל־stale-while-revalidate ב־`useAsync`).
* החלפת סרגל הניווט התחתון של המורה בנייד (4–5 יעדים + תפריט "עוד" או מגירת ניווט).
* פתרון סכנת איבוד התשובה בשמירה האוטומטית בהגשת מטלה (`WorkspacePage`).
* הוספת אישור לפעולות הרסניות והגנה מפני עזיבת `QuestionEditorPage` עם שינויים שלא נשמרו.
* הנגשת `ImportsListPage`, חשיפת `RosterPanel` בנפרד מ־`JoinLinkPanel`, והסרת הדלפת המונח הפנימי `Claude` מכותרת הקורס (`UX-020`).

---

## פרק ב — מתודולוגיית הבדיקה

### היקף הקבצים שנסרקו
הביקורת בוצעה על הארכיון המלא `edtech-main.zip` (תיקיית `src/` הכוללת **20,063 שורות קוד** ב־React 19, React Router 7, CSS Modules, CodeMirror 6, KaTeX, MathLive ו־Supabase client):
* **תשתית וניתוב:** `index.html`, `package.json`, `src/App.jsx`, `src/styles/tokens.css`, `src/styles/global.css`, `src/layouts/*`, `src/lib/*`, `src/pages/NotFoundPage.jsx`, `src/i18n/he.js`.
* **רכיבי UI, Markdown וקוד:** כלל קובצי `src/components/ui/*`, `src/components/markdown/*` (כולל `math/MathPanel.jsx`), `src/components/code/*`, `src/components/brand/*`.
* **כל 13 מודולי הפיצ'רים:** `auth`, `dashboard`, `students`, `content`, `classes`, `questions`, `imports`, `lessons`, `assignments`, `review`, `workspace`, `student`, `notifications`.

### כלים ושיטות בדיקה
* **ניתוח קוד סטטי מעמיק (Static UX Code Audit):** קריאת 100% מרכיבי הממשק, ניהול המצב (`state`, `useAsync`, `useAutosave`, `useCollapsed`), נתיבי הניווט, קובצי ה־CSS Modules, מדיה־קווריז (`@media`), ותכונות נגישות (`aria-*`, `role`, `tabIndex`, `inert`, `<dialog>`, `<main>`).
* **בדיקת ניגודיות חישובית (WCAG 2.2 Contrast Formula):** חישוב מדויק ב־Python של יחסי הניגודיות (Relative Luminance) לכל זוגות הצבעים המוגדרים ב־`src/styles/tokens.css` ו־`Logo.module.css`.

### מגבלות הבדיקה ומה לא ניתן היה לבדוק בפועל
הארכיון אינו כולל `node_modules`, וסביבת הבדיקה מנותקת מאינטרנט (אין אפשרות להתקין חבילות או להתחבר לשרת Supabase). בהתאם לכך:
* **לא בוצעה הרצה חיה בדפדפן או ב־Playwright.**
* **לא נבדקו חזותית** רוחבי המסך (320px–1920px) על ממשק מורץ, התנהגות מקלדת וירטואלית פיזית ב־iOS/Android, אנימציות בזמן אמת, קריאת מסך חיה (NVDA/VoiceOver), או ביצועי רינדור עם מאות רשומות אמיתיות.
* כלל הממצאים מסומנים בשקיפות מלאה לפי סוג הראיה:
  * **`CODE`** — זוהה ואומת ישירות בקוד המקור (JSX/JS/CSS) או בחישוב צבעים מדויק.
  * **`INFERRED`** — השלכת UX ישירה וסבירה הנובעת מהקוד שנסרק, הדורשת אימות חזותי/אינטראקטיבי בסביבה חיה.
  * **`NOT TESTED`** — היבטים שלא ניתן לאמת ללא הרצה חיה.
  * *(לא נעשה שימוש בתיוג `VERIFIED` מאחר שלא הורצה בדיקה אינטראקטיבית בדפדפן.)*

---

## פרק ג — מפת המערכת

### 1. מיפוי כלל הנתיבים והמסכים (`src/App.jsx`)

| נתיב (Route) | מסך / קומפוננטה | קהל יעד | תפקיד ופעולות מרכזיות | קובץ מקור |
| :--- | :--- | :--- | :--- | :--- |
| `/` | `RootRedirect` | משותף | ניתוב אוטומטי ל־`/teacher` או `/student` לפי תפקיד | `src/features/auth/RootRedirect.jsx` |
| `/login` | `LoginPage` | ציבורי | התחברות באימייל+סיסמה ומעבר למצב איפוס סיסמה | `src/features/auth/LoginPage.jsx` |
| `/set-password` | `SetPasswordPage` | ציבורי | הגדרת סיסמה ראשונית מהזמנה או איפוס סיסמה | `src/features/auth/SetPasswordPage.jsx` |
| `/join/:token` | `JoinPage` | תלמיד (ציבורי) | הצטרפות עצמית לכיתה: בחירת שם, אימות ת"ז, הרשמה/כניסה ואימות מייל | `src/features/classes/JoinPage.jsx` |
| `/teacher` | `TeacherHomePage` | מורה | לוח בקרה: התראת שינויי TeacherApp, אריחי תלמידים, קורסים ומספר שאלות | `src/features/dashboard/TeacherHomePage.jsx` |
| `/teacher/students` | `StudentsPage` | מורה | הזמנת תלמיד חדש, צפייה ברשימת תלמידים, ארכוב, שחזור ומחיקה קשה | `src/features/students/StudentsPage.jsx` |
| `/teacher/courses` | `CoursesPage` | מורה | רשימת קורסים, יצירת קורס חדש, סידור סדר קורסים, הצגת ארכיון | `src/features/content/CoursesPage.jsx` |
| `/teacher/courses/:courseId` | `CoursePage` | מורה | עריכת קורס, כיתות (כולל קישור הצטרפות, רשימת כיתה ו־TeacherApp), עץ נושאים וסטטוס לימוד, שיוך תלמידים, שפות, תגיות טעויות, העתקה ל־Claude, ארכוב ומחיקה | `src/features/content/CoursePage.jsx` |
| `/teacher/classes` | `TeacherClassesPage` | מורה | רשימת כלל הכיתות, התראת TeacherApp, גיבוי מזהים (לבעלים), כניסה ללוח כיתה או לקורס | `src/features/classes/TeacherClassesPage.jsx` |
| `/teacher/classes/:classId` | `TeacherClassBoardPage` | מורה | לוח כיתה: פרסום פוסטים, הצמדה, קישור לשיעורון/מטלה, ניהול תגובות | `src/features/classes/TeacherClassBoardPage.jsx` |
| `/teacher/lessons` | `LessonsPage` | מורה | העלאת שיעורוני HTML/ZIP (ריבוי קבצים), שיוך לקורס ונושאים, רשימת שיעורונים | `src/features/lessons/LessonsPage.jsx` |
| `/teacher/lessons/:lessonId` | `LessonDetailPage` | מורה | ניהול גרסאות שיעורון, תצוגה מקדימה, פרסום/ביטול פרסום, שחזור גרסה, נושאים וגישה מוקדמת לכיתות | `src/features/lessons/LessonDetailPage.jsx` |
| `/teacher/questions` | `QuestionBankPage` | מורה | מאגר שאלות: חיפוש חי, 5 מסננים, קיבוץ לפי קורס, מעבר ליצירה/ייבוא | `src/features/questions/QuestionBankPage.jsx` |
| `/teacher/questions/new` | `QuestionEditorPage` | מורה | יצירת שאלה חדשה (פרטים, תוכן Markdown/Math, קוד התחלתי, נושאים, רמזים, פתרון, הערות) | `src/features/questions/QuestionEditorPage.jsx` |
| `/teacher/questions/:questionId` | `QuestionEditorPage` | מורה | עריכת שאלה קיימת, כרטיס מקור ייבוא (`SourceCard`), ניהול וריאנטים לשפות (`VariantsPanel` + AI) | `src/features/questions/QuestionEditorPage.jsx` |
| `/teacher/questions/import` | `ImportsListPage` | מורה | רשימת תהליכי ייבוא מ־PDF, סטטוסים, כניסה לבדיקה וארכוב (**לא נגיש בניווט!**) | `src/features/imports/ImportsListPage.jsx` |
| `/teacher/questions/import/new` | `NewImportPage` | מורה | העלאת קובץ PDF, בדיקה מקדימה, מטה־דאטה ואישור זכויות יוצרים | `src/features/imports/NewImportPage.jsx` |
| `/teacher/questions/import/:importId` | `ImportRunPage` | מורה | מעקב עיבוד PDF בחלקים (השהיה/המשך/ניסיון חוזר), זיהוי כפילות ורשימת מועמדים | `src/features/imports/ImportRunPage.jsx` |
| `/teacher/questions/import/:importId/review` | `ImportReviewPage` | מורה | בדיקה ועריכת שאלות מיובאות מול טקסט/תמונת ה־PDF המקורית, אישור או דחייה | `src/features/imports/ImportReviewPage.jsx` |
| `/teacher/assignments` | `AssignmentsPage` | מורה | רשימת מטלות מקובצת לפי קורס, יצירת טיוטת מטלה חדשה | `src/features/assignments/AssignmentsPage.jsx` |
| `/teacher/assignments/:assignmentId` | `AssignmentPage` | מורה | עריכת מטלה, שפה, בחירת שאלות ומדיניות רמז/פתרון, שיוך תלמידים, פרסום/סגירה/שכפול, טבלת התקדמות | `src/features/assignments/AssignmentPage.jsx` |
| `/teacher/assignments/:assignmentId/review` | `ReviewPage` | מורה | בדיקת הגשות לפי תלמיד ושאלה, הצעת AI, הכרעה, משוב, הערה פרטית, תגיות ושליחה לתלמיד | `src/features/review/ReviewPage.jsx` |
| `/teacher/review` | `ReviewQueuePage` | מורה | תור בדיקות מרכזי (תלמיד × מטלה) המוביל ישירות לשאלה הראשונה הממתינה | `src/features/review/ReviewQueuePage.jsx` |
| `/student` | `StudentHomePage` | תלמיד | מסך בית: קיצורי דרך, הגשות קרובות, נושאים פעילים, קורסים ורשימת מטלות | `src/features/dashboard/StudentHomePage.jsx` |
| `/student/subjects` | `SubjectsPage` | תלמיד | רשימת המקצועות (קורסים) שאליהם התלמיד משויך | `src/features/student/SubjectsPage.jsx` |
| `/student/subjects/:courseId` | `SubjectMapPage` | תלמיד | מפת למידה: יחידות ונושאים ראשיים עם סטטוס (`טרם נלמד` / `לומדים עכשיו` / `נלמד`) | `src/features/student/SubjectMapPage.jsx` |
| `/student/library` | `LibraryPage` | תלמיד | ספריית למידה: שיעורונים זמינים לפי מקצוע + רשימת נושאים זכאים לשיעורונים | `src/features/student/LibraryPage.jsx` |
| `/student/board` | `StudentBoardPage` | תלמיד | לוח הכיתה של התלמיד (כולל בורר כיתה בריבוי כיתות), קריאת פוסטים וכתיבת תגובות | `src/features/classes/StudentBoardPage.jsx` |
| `/student/lessons/:lessonId` | `StudentLessonPage` | תלמיד | צפייה בשיעורון אינטראקטיבי בתוך `LessonFrame` מבודד (`iframe srcDoc`) עם שמירת התקדמות מקומית | `src/features/lessons/StudentLessonPage.jsx` |
| `/student/assignments/:assignmentId` | `WorkspacePage` | תלמיד | סביבת פתרון מטלה: ניווט שאלות, עורך קוד/טקסט עם autosave, רמזים, פתרון, משוב והגשת מטלה | `src/features/workspace/WorkspacePage.jsx` |
| `*` | `NotFoundPage` | משותף | דף שגיאה 404 עם קישור חזרה ל־`/` | `src/pages/NotFoundPage.jsx` |

### 2. תפריטים, רכיבים מרכזיים ומצבי ממשק
* **מעטפת ניווט (`AppShell.jsx`):** במחשב (`> 800px`) — סרגל צד ימני קבוע ברוחב `232px` הכולל לוגו, `NotificationBell`, פריטי ניווט וכרטיס משתמש + כפתור יציאה. בנייד (`<= 800px`) — סרגל עליון (`topbar`) עם לוגו, פעמון ויציאה, וסרגל תחתון (`tabbar`) עם כל פריטי הניווט (8 למורה, 4 לתלמיד).
* **חלוניות קופצות ופופאוברים:** `ConfirmDialog` (`<dialog>` טבעי), `DeleteStudentDialog`, `CloneAssignmentDialog`, `NotificationPanel` (popover במחשב, מסך מלא בנייד).
* **אקורדיונים ולשוניות:** `Collapsible` (ב־`CoursePage`, `CourseGroups`, `VariantsPanel`, `SourceCard`, `ImportReviewPage`), אקורדיון מותאם אישית ב־`SubjectMapPage` (`UnitCard`), עץ נפתח ב־`TopicTree` ו־`TopicPicker`, אלמנט `<details>` ב־`WorkspacePage`, `ReviewPage`, `VariantsPanel` ו־`MathPanel`; לשוניות (`role="tablist"`) ב־`JoinPage`, `EnrollmentPanel`, `ReviewPage` ו־`SegmentedControl`.
* **מצבי מערכת:** `LoadingState` (ספינר מרכזי — אין שימוש ב־Skeleton בשום מסך), `ErrorState` (עם כפתור "נסו שוב"), `EmptyState` (כרטיס מקווקו עם אייקון), `ToastHost` (גלובלי), ועוד 3 תבניות מקומיות של באנרים להודעות הצלחה (`flash` ב־`QuestionBankPage`, `successNote` ב־`CoursesPage`/`AssignmentPage`/`EnrollmentPanel`, `success` ב־`WorkspacePage`/`ReviewPage`).

### 3. רכיבים נסתרים, לא נגישים בניווט או מתים בקוד
1. **`ImportsListPage` (`/teacher/questions/import`):** אינו מופיע ב־`TeacherLayout.jsx` ואף לא כקישור מ־`QuestionBankPage.jsx` (שמקשר ישירות ל־`/teacher/questions/import/new`). ניתן להגיע אליו רק בלחיצה על "ייבוא שאלות" ואז "חזרה לרשימת הייבואים" מתוך טופס הייבוא החדש (`NewImportPage.jsx:106`).
2. **`ListMotif.jsx` (`src/components/brand/ListMotif.jsx`):** רכיב דקורטיבי של רשימה מקושרת שקיים בקוד אך אינו מיובא בשום מקום בפרויקט.
3. **`IdentityBackupCard.jsx` ו־`TaSyncPanel.jsx` / `TaLinkForm.jsx` / `TaChangesBanner.jsx`:** מוצגים מותנית רק למורה שהוא בעל אינטגרציית TeacherApp (נשלט ע"י תגובת שרת — שקט לחלוטין עבור שאר המורים).
4. **`RosterPanel.jsx`:** אינו מופיע כרכיב עצמאי בעמוד הכיתות או בעמוד הכרטיס של הכיתה; הוא מרונדר אך ורק בתוך `JoinLinkPanel.jsx:77`, שנפתח רק לאחר לחיצה על "קישור הצטרפות".

---

## פרק ד — ביקורת חוויית המורה

### מסע 1: כניסה למערכת והגעה למשימות היומיומיות
* **נקודת התחלה:** `/login` → **יעד:** זיהוי מיידי של הגשות הממתינות לבדיקה או מטלות פעילות.
* **שלבים:** הזנת אימייל + סיסמה → כניסה → נחיתה ב־`/teacher` (`TeacherHomePage`).
* **מספר קליקים:** 2 פעולות קלט + קליק כניסה; להגעה לתור הבדיקות נדרש קליק נוסף בניווט הצדדי (במחשב) או בסרגל התחתון הצפוף (בנייד).
* **חיכוכים ונקודות בלבול:**
  * `TeacherHomePage.jsx` מציג רק 3 נתונים סטטיים: מספר תלמידים (עם מחרוזת שמות חתוכה בשורה אחת ב־`ellipsis`), מספר קורסים ומספר שאלות פעילות. **אין שום אזכור על לוח הבקרה להגשות שממתינות לבדיקה, למטלות פעילות, לכיתות או לשיעורונים.**
  * בזמן טעינה, `coursesQ` ו־`countQ` אינם מציגים placeholder, ולכן האריחים "קופצים" פנימה באיחור לאחר שכבר הוצג מסך התלמידים (`TeacherHomePage.jsx:44-57`).
* **מסלול משופר:** הוספת כרטיס "ממתין לבדיקה" בראש `TeacherHomePage` עם קישור ישיר ל־`/teacher/review`, לצד כרטיסי מטלות פעילות וכיתות, וטעינה מאוחדת עם Skeleton.

### מסע 2: יצירת קורס והגדרת נושאי לימוד
* **נקודת התחלה:** `/teacher/courses` → **יעד:** קורס חדש עם עץ נושאים (יחידה → נושא → תת־נושא).
* **שלבים:** קליק "קורס חדש" → מילוי שם, קוד, שפה ותיאור → "יצירת קורס" → קליק על כרטיס הקורס החדש → פתיחת אקורדיון "יחידות ונושאים" (סגור כברירת מחדל!) → הקלדת שם יחידה + "הוסף יחידה" → קליק על כפתור `+` (`34×34px`) להוספת נושא.
* **מספר קליקים:** מינימום **6 קליקים** (ללא הקלדה) עד פתיחת הוספת נושא ראשון.
* **חיכוכים ושלבים מיותרים:**
  * יצירת קורס (`CoursesPage.jsx:41-45`) אינה מעבירה אוטומטית אל הקורס החדש ואינה מציגה Toast — היא רק סוגרת את הטופס ומרעננת את הרשימה (תוך הבהוב `<LoadingState />`).
  * בכניסה ל־`CoursePage.jsx`, **כל 5 הפאנלים** (`ClassesPanel`, `TopicTree`, `EnrollmentPanel`, `CourseLanguagesPanel`, `MistakeTagsPanel`) סגורים כברירת מחדל (`defaultOpen={false}`) ללא ספירת פריטים בכותרת!
  * בראש `CoursePage.jsx:72-75` מופיע כפתור בולט `"העתקת נושאי הקורס ל־Claude"` — מונח זר למורים שאינם טכנולוגיים.
* **מסלול משופר:** ניווט אוטומטי לקורס החדש לאחר יצירה (או הצגת Toast עם קישור), פתיחת `TopicTree` כברירת מחדל בקורס חדש, הצגת מונה פריטים (`meta`) בכל כותרת `Collapsible`, והעברת ייצוא הנושאים לתפריט משני בלשון ניטרלית ("העתקת עץ הנושאים כ־JSON").

### מסע 3: יצירת כיתה, העלאת רשימת תלמידים (Roster) וחיבור קבוצה מ־TeacherApp
* **נקודת התחלה:** המורה לוחץ על **"כיתות"** בניווט הראשי (`/teacher/classes`).
* **יעד:** יצירת כיתה חדשה / העלאת אקסל תלמידים / חיבור קבוצה מ־TeacherApp.
* **שלבים בפועל:**
  1. כניסה ל־`/teacher/classes` — מגלה שאין שם כפתור "כיתה חדשה", אין טופס TeacherApp ואין העלאת תלמידים.
  2. לחיצה על "ניהול" (לינק אפור חלש) או מעבר ל־`/teacher/courses` → בחירת קורס.
  3. פתיחת אקורדיון "כיתות" (סגור כברירת מחדל).
  4. ליצירת כיתה: גלילה לתחתית הפאנל והזנת שם כיתה (`ClassesPanel.jsx:99`).
  5. להעלאת רשימת תלמידים (Roster): לחיצה על "קישור הצטרפות" (`linkOpen[c.id]`) → גלילה לתחתית `JoinLinkPanel` כדי למצוא את `RosterPanel`!
* **מספר קליקים:** **5–7 קליקים** ומעבר בין 2 אזורי ניווט שונים.
* **חיכוכים ונקודות בלבול:** זהו אחד הכשלים הארכיטקטוניים הבולטים במערכת. מורה שלוחץ "כיתות" מצפה לנהל שם כיתות. בנוסף, `TaSyncPanel.jsx:66` מציג את רשימת השינויים מ־TeacherApp בתוך `ul.memberList` (`display: flex; flex-wrap: wrap`), מה ששובר את הסריקה הטבלאית של השינויים.
* **מסלול משופר:** להפוך את `/teacher/classes` למרכז ניהול הכיתות המלא (יצירת כיתה עם בורר קורס, ניהול חברי כיתה, טאב/פאנל נפרד ל־Roster, קישור הצטרפות וסנכרון TeacherApp), תוך שמירת קיצור דרך מתוך `CoursePage`.

### מסע 4: צפייה ברשימת תלמידים, הוספה ועדכון
* **נקודת התחלה:** `/teacher/students` (`StudentsPage.jsx`).
* **חיכוכים:**
  * אין חיפוש לפי שם, אין סינון לפי קורס/כיתה או סטטוס הזמנה, ואין מיון.
  * הרשימה מציגה רק שם ותאריך הצטרפות — ללא אימייל, ללא רשימת הקורסים/כיתות של התלמיד, וללא אפשרות לערוך שם תלמיד או לשלוח מחדש הזמנה ישירות מהשורה כאשר הסטטוס הוא `pending`.
  * ב־`InviteStudentForm` בקורס רב־שפתי (`data-with-language`), הגריד ב־`students.module.css:11` מוגדר ל־3 עמודות (`1fr 1fr auto`) עבור 4 שדות, מה שגורם לשבירת שורה לא מסודרת של כפתור ההזמנה.
  * כל פעולת הזמנה/ארכוב/שחזור קוראת ל־`reload()` ומוחקת את כל הרשימה לטובת ספינר.

### מסע 5: יצירת שאלה או ייבוא מ־PDF וניהול וריאנטים
* **נקודת התחלה:** `/teacher/questions`.
* **חיכוכים:**
  * בראש העמוד שני כפתורים ראשיים זהים לחלוטין בעיצובם (`styles.linkButton`): "ייבוא שאלות מ־PDF" ו"שאלה חדשה" — ללא היררכיה.
  * אין דרך להגיע ל־`ImportsListPage` (`/teacher/questions/import`) מתוך מאגר השאלות כדי לחזור לייבוא שהופסק באמצע.
  * בעורך השאלה (`QuestionEditorPage.jsx`), שמירה תמיד זורקת את המורה חזרה למאגר השאלות (`navigate(bankPath)`), גם אם המורה הגיע ממסך מטלה כדי להוסיף וריאנט או רוצה להמשיך לערוך וריאנטים.
  * אין הגנת ניווט פנימי (`useBlocker`) מפני אובדן שינויים בלחיצה על קישורי הניווט (רק `beforeunload` לסגירת טאב).
  * מחיקת וריאנט שפה ב־`VariantsPanel.jsx:191` מתבצעת מיד ללא אישור.

### מסע 6: יצירת מטלה, שיוך לתלמידים/כיתה ופרסום
* **נקודת התחלה:** `/teacher/assignments` → יצירת מטלה → מעבר ל־`/teacher/assignments/:assignmentId`.
* **חיכוכים קריטיים:**
  * **אין שיוך מטלה לכיתה שלמה או כפתור "בחר הכל"!** ב־`StudentsPanel` (`AssignmentPage.jsx:437-448`) המורה נדרש לסמן ידנית צ'קבוקס לכל תלמיד בנפרד.
  * **קפיצת עמוד בכל סימון תלמיד:** כל לחיצה על תלמיד מפעילה `rQ.reload()`, ומאחר ששורה 184 מתנה את רינדור `StudentsPanel` ב־`rQ.status === 'ready'`, הפאנל **נעלם מה־DOM ומופיע מחדש** בכל קליק! בכיתה של 30 תלמידים מדובר ב־30 קליקים + 30 קפיצות עמוד.
  * שמירת פרטי מטלה (`DetailsPanel`) מפעילה `aQ.reload()` שמוחק את **כל עמוד המטלה** לספינר (`AssignmentPage.jsx:60`).
  * ב־`AssignmentsPage.jsx` אין חיפוש או סינון לפי סטטוס (טיוטה / פורסם / סגור).

### מסע 7: העלאה ופרסום של שיעורון
* **נקודת התחלה:** `/teacher/lessons` → העלאת קובצי HTML/ZIP → כניסה ל־`/teacher/lessons/:lessonId`.
* **חיכוכים קריטיים:**
  * **באג מחיקת תור העלאה (`LessonsPage.jsx:27-29`):** בעת העלאת מספר שיעורונים ב־`UploadPanel`, לחיצה על "שמור טיוטה" או "שמור הכל" מפעילה `list.reload()`, שמעביר את `loading` ל־`true` ו**מנתק את `UploadPanel` מה־DOM** — מה שמוחק מיד את שאר השיעורונים הממתינים בתור!
  * ב־`LessonDetailPage.jsx`, פרסום גרסה, ביטול פרסום, ארכוב ו**שחזור גרסה** (שמאפס את התקדמות התלמידים!) מתבצעים ללא `ConfirmDialog`, וכל פעולה מוחקת את המסך כולו לספינר (`q.status === 'loading'`).

### מסע 8: מעקב התקדמות ובדיקת הגשות
* **נקודת התחלה:** `/teacher/review` (`ReviewQueuePage`) או `ProgressPanel` בתוך מטלה.
* **חיכוכים:**
  * ב־`ReviewQueuePage.jsx` אין סינון לפי קורס, מטלה או כיתה, ואין שורת חיפוש.
  * ב־`ReviewPage.jsx`, כפתור שליחת המשוב לתלמיד מושבת עד שכל השאלות מוכנות, אך אינו מציין **אילו שאלות חסרות**; ל־6 המצבים של צ'יפ השאלה (`qChips`) אין מקרא; וב־`FeedbackForm.jsx:127-130` יש כפתור "תצוגה מקדימה" **כפול** מיותר מתחת ל־`MarkdownField` שכבר כולל תצוגה מקדימה מובנית.
  * ב־`ProgressPanel.jsx:33`, כפתור "רענן" הפך בטעות לכפתור ראשי סגול ענק בגלל התנגשות שם מחלקה `.linkBtn` ב־`assignments.module.css:11, 103`.

---

## פרק ה — ביקורת חוויית התלמיד

### מסע 1: הרשמה, הצטרפות לכיתה (`/join/:token`) וכניסה ראשונה
* **נקודת התחלה:** קישור הצטרפות מהמורה (`/join/:token`) → **יעד:** שיוך לכיתה והגעה למסך הבית.
* **שלבים:** בחירת שם מהרשימה + הזנת ת"ז → אימות → הרשמה (אימייל + סיסמה) → המתנה לאימות מייל + לחיצה על "אישרתי, המשך" → מעבר ל־`/student`.
* **חיכוכים ונקודות בלבול לתלמידים צעירים:**
  * אין מחוון שלבים (למשל "שלב 1 מתוך 3: זיהוי") — התלמיד אינו יודע איפה הוא בתהליך וכמה שלבים נשארו.
  * רשימת בחירת השם (`JoinPage.jsx:89`) היא `<select>` גולמי ללא עיצוב המערכת וללא חיפוש (בכיתה של 35 תלמידים סריקה ידנית בנייד מסורבלת).
  * בשדה הסיסמה (הן ב־`JoinPage.jsx:64` והן ב־`LoginPage.jsx:89` ו־`SetPasswordPage.jsx:55`) **אין כפתור הצגה/הסתרה של סיסמה** (`Show/Hide Password`). תלמידים צעירים בנייד טועים רבות בהקלדת סיסמה מוסתרת.
  * ב־`JoinPage.jsx:68`, כפתור ההרשמה מושבת (`disabled={!email || !password}`) אך אם הסיסמה קצרה מ־8 תווים ההודעה מופיעה רק אחרי לחיצה, ללא רמז מוקדם מתחת לשדה (`hint`).

### מסע 2: איתור מקצוע, מפת למידה וספריית שיעורונים
* **נקודת התחלה:** `/student` (`StudentHomePage`) → `/student/subjects` → `/student/subjects/:courseId` ו־`/student/library`.
* **חיכוכים:**
  * **הבהוב "ריק כוזב" במסך הבית (`StudentHomePage.jsx:29-32, 48, 64`):** בזמן ש־`libQ` ו־`assignmentsQ` נטענים, מסך הבית מציג לתלמיד `"אין הגשות קרובות"` ו־`"אין נושאים פעילים כרגע"` (כאילו אין לו משימות!), ורק לאחר מכן הנתונים קופצים פנימה.
  * **כפילות ניווט במסך הבית:** כפתורי הקיצור (`מקצועות`, `ספריית למידה`) משכפלים את הניווט הקיים כבר בסרגל הצד/התחתון, תוך השמטת "לוח הכיתה".
  * **מפת למידה לא אינטראקטיבית (`SubjectMapPage.jsx`):** נושאים במפת הלמידה אינם לחיצים ואינם מובילים לשיעורונים או למטלות הקשורות לנושא. בנוסף, בנייד (`<= 560px`) `.unitMeta { display: none; }` מסתיר את מונה ההתקדמות ("נלמדו X מתוך Y").
  * **בלבול וכפילות ב־`LibraryPage.jsx`:** הדף מציג שני אזורים נפרדים — שיעורונים למעלה, ו"נושאים מוכנים לספרייה" למטה — שבהם שמות השיעורונים מופיעים כטקסט רגיל **שאינו לחיץ** (`LibraryPage.jsx:68-69`). בנוסף, `lq` (טעינת השיעורונים) חסר מצב טעינה, כך שהשיעורונים קופצים מעל רשימת הנושאים באיחור.

### מסע 3: פתיחת מטלה, פתרון שאלות, רמזים, פתרון והגשה (`WorkspacePage.jsx`)
* **נקודת התחלה:** לחיצה על כרטיס מטלה ב־`/student` → `/student/assignments/:assignmentId`.
* **חיכוכים משמעותיים:**
  * **הוראות מטלה מוסתרות כברירת מחדל (`WorkspacePage.jsx:172`):** `<details className={styles.instructions}>` סגור כברירת מחדל. תלמיד צעיר עלול להתחיל לפתור בלי לקרוא הנחיות קריטיות של המורה.
  * **חוסר מקרא ובהירות ב־Stepper (`WorkspacePage.jsx:178-197`):** ארבעה אייקונים וצבעים שונים (עיגול מקווקו, עיפרון, שעון, וי) ללא מקרא. כמו כן, תלמיד שמקליד תו בודד בשאלת קוד או רווח מקבל `draft`, אך ייתכן ש־`isQuestionAnswered` יחשב אותו כ"לא נענה" (בגלל `normalizeCode`) — פער בין מראה הסטפר לבין חסימת ההגשה.
  * **אי־ידיעה אילו שאלות חוסמות הגשה (`WorkspacePage.jsx:247-265`):** כאשר כפתור "הגשת מטלה" מושבת, מופיע רק מונה ("ענית על 4 מתוך 5") ללא ציון או קישור לשאלה החסרה.
  * **פער כלים בכתיבת תשובה (`WorkspacePage.jsx:324-330`):**
    * בשאלות טקסט/מעקב (`text`/`tracing`), התלמיד מקבל `<textarea>` פשוט בלבד — **ללא `MathPanel`** (תלמיד במתמטיקה אינו יכול לכתוב שבר או שורש, בעוד המורה כותב שאלות ומשוב עם `MathPanel`!).
    * בשאלות קוד (`code`), **אין כפתור "איפוס לקוד התחלתי"**. תלמיד שמחק בטעות את חתימת הפונקציה תקוע ללא דרך לשחזר אותה.
  * **סכנת איבוד תשובה במעבר שאלה + הגשה (`WorkspacePage.jsx:131-132, 209, 298-301`):** מאחר ש־`AnswerEditor` ממומש רק עבור השאלה הפעילה, מעבר משאלה 1 לשאלה 2 מנתק את `AnswerEditor` של שאלה 1 ומאפס את `flushRefs.current[q1Id] = null`. אם השמירה האוטומטית של שאלה 1 נכשלה ברשת, לחיצה על "הגש מטלה" תגיש גרסה ישנה או ריקה של שאלה 1 ללא התראה!
  * **שקיפות בחשיפת רמזים (`HintsPanel`):** התלמיד לוחץ "חשוף רמז" בלי לדעת שהמורה רואה בדיוק כמה רמזים נחשפו והאם הפתרון נצפה.
  * **התראה לאחר הגשה:** הודעת ההצלחה (`submitFlash`) מופיעה כפס טקסט בתחתית הדף (`WorkspacePage.jsx:266`) במקום `showToast` בולט.

### מסע 4: צפייה במשוב, התמודדות עם שגיאות ולוח הכיתה
* **משוב (`FeedbackCard`):** הצגה ברורה וטובה (אייקון + טקסט הכרעה + תאריך + Markdown), אך ב־`StudentHomePage` אין אינדיקציה ישירה על כרטיס המטלה ש"התקבל משוב חדש" או "הוחזר לתיקון" (הסטטוסים בכרטיס הם רק `חדש / בתהליך / הושלם / סגור` — `StudentHomePage.jsx:98-99`).
* **לוח הכיתה (`StudentBoardPage.jsx:23`):** בורר הכיתה (כשיש יותר מכיתה אחת) הוא `<select>` לא מעוצב בכותרת הדף, והוספת תגובה גורמת לרענון כל הלוח ולקיפול רשימת התגובות (`ClassBoard.jsx:69, 197`).

---

## פרק ו — ביקורת רכיבי ממשק

### 1. תפריטים ואקורדיונים
* **חוסר אחידות ב־3 מימושים שונים:**
  1. `Collapsible` (`src/components/ui/Collapsible.jsx`) — נגיש, עם `aria-expanded`, אנימציית `grid-template-rows`, זיכרון ב־`sessionStorage` וחץ המסתובב מ־90° ל־0°.
  2. `UnitCard` (`SubjectMapPage.jsx:14-49`) — מימוש עצמאי עם חץ שמסתובב ל־180°, ללא אנימציה וללא שמירת מצב.
  3. `<details>` טבעי (`WorkspacePage`, `ReviewPage`, `VariantsPanel`, `MathPanel`) — עיצוב ברירת מחדל של הדפדפן, ללא אחידות חזותית או שמירת מצב.
* **אקורדיונים סגורים ללא תצוגה מקדימה:** ב־`CoursePage`, חמשת פאנלי ה־`Collapsible` סגורים כברירת מחדל ול־4 מהם חסר `meta` (ספירת כיתות, נושאים, תלמידים, תגיות).
* **כיווניות חץ ב־`Collapsible.module.css:20-21`:** `.chevron` מוגדר `transform: rotate(90deg)` כברירת מחדל וב־RTL. עם אייקון `ChevronDown` של Lucide, סיבוב של `+90deg` מפנה את החץ **שמאלה** (לכיוון התוכן בקריאה מימין לשמאל — מצוין), אך ב־`UnitCard` (`SubjectMapPage`) החץ מצביע **למטה** כשסגור ו**למעלה** כשפתוח — סתירה סימנטית בין מסכים.

### 2. רשימות וטבלאות
* **היעדר חיפוש, סינון ומיון רוחבי:** `StudentsPage`, `AssignmentsPage`, `LessonsPage`, `TeacherClassesPage` ו־`ReviewQueuePage` הן רשימות שטוחות ללא שום חיפוש או סינון. רק `QuestionBankPage` (ובורר השאלות במטלה) תומכים בחיפוש ובסינון.
* **מגבלת רשומות ללא דפדוף (`QuestionBankPage.jsx:192`):** כאשר המאגר מגיע ל־`LIST_LIMIT`, מוצגת רק הערת טקסט ללא כפתור "טען עוד" או דפדוף.
* **טבלת התקדמות (`ProgressPanel.jsx`):** גלילה אופקית (`.tableWrap { overflow-x: auto }`), אך עמודת שם התלמיד (`th[scope="row"]`) **אינה מקובעת (`position: sticky`)** — במטלה עם 6+ שאלות, גלילה שמאלה מעלימה את שמות התלמידים!

### 3. כפתורים ומשוב ללחיצה
* **התנגשות CSS קריטית (`assignments.module.css:11` מול `103`):** `.linkBtn` הוגדר פעמיים — ההגדרה השנייה (כפתור ראשי סגול בגובה 44px) דורסת את ההגדרה הראשונה (קישור טקסט עדין) והופכת את כפתור "רענן" ב־`ProgressPanel` לכפתור Primary בולט.
* **חוסר אינדיקטור טעינה ב־`Button.jsx`:** העברת `loading={true}` משביתה את הכפתור ומגדירה `aria-busy`, אך אינה מציגה ספינר! במקומות שבהם הקורא אינו מחליף ידנית את הטקסט (כמו `ClassesPanel`, `TaLinkForm`, `JoinLinkPanel`, `ClassBoard`, `UploadPanel`, `DetailsPanel`, `ReviewPage`), המשתמש אינו רואה שהפעולה מתבצעת.
* **כפתורים מתחרים (`QuestionBankPage.jsx:112-115`):** שני כפתורים בעיצוב Primary זהה זה לצד זה בכותרת.
* **פעולות הרסניות ללא אישור:** יציאה מהמערכת (`AppShell`), הסרת תלמיד מכיתה (`ClassesPanel:65`), הסרת תלמיד מקורס (`EnrollmentPanel:103`), הסרת תלמיד מרשימת כיתה (`RosterPanel:90`), מחיקת תגובה (`ClassBoard:88`), מחיקת וריאנט שפה (`VariantsPanel:191`), הסרת שפה מקורס (`CourseLanguagesPanel:47`), ארכוב/ביטול פרסום/שחזור גרסת שיעורון (`LessonDetailPage:59-93`).

### 4. טפסים, שדות קלט ועורכים
* **חוסר אחידות ברכיבי הקלט:** `Select.jsx` אינו תומך ב־`error` או `aria-describedby`; `TextArea.jsx:12` אינו מקשר `errorId` ב־`aria-describedby`; `TextField.jsx` אינו מציג סימון חזותי לשדה חובה (`required`).
* **שימוש ב־`<select>` גולמי ללא עיצוב:** `JoinPage.jsx:89` ו־`StudentBoardPage.jsx:23` עוקפים את `<Select>` ומציגים תיבות בחירה גולמיות של הדפדפן.
* **שימוש ב־`<textarea>` גולמי לקוד:** `ImportReviewPage.jsx:317` משתמש ב־`<textarea>` במקום ב־`<CodeEditor>` עבור קוד פתרון.
* **כפילות תצוגה מקדימה:** `FeedbackForm.jsx:127-130` מציג כפתור תצוגה מקדימה שני מתחת ל־`MarkdownField` שכבר כולל כפתור כזה בסרגל הכלים שלו.
* **התנגשות `name="mathkind"` ב־`MathPanel.jsx:122-123`:** שם רדיו קשיח שעלול לגרום להתנגשות אם שני פאנלי נוסחאות נפתחים במקביל באותו טופס (למשל ב־`QuestionEditorPage` שיש בו 5 שדות `MarkdownField`).
* **שימוש ב־`document.execCommand` המיושן (`MarkdownField.jsx:41`):** עלול להיכשל בדפדפנים עתידיים (קיים fallback, אך הוא מאבד את היסטוריית ה־Undo הטבעית של הדפדפן).

### 5. חלוניות קופצות, התראות והודעות Toast
* **`Toast.jsx:35` (באג אייקון):** גם כאשר `kind === 'error'`, ה־Toast מרנדר `<CheckCircle2 />` (אייקון הצלחה ירוק/וי) במקום `AlertCircle`!
* **פיצול מנגנוני משוב:** חלק מהמסכים משתמשים ב־`showToast`, בעוד `QuestionBankPage`, `CoursesPage`, `AssignmentPage`, `StudentsPage`, `WorkspacePage` ו־`ReviewPage` מרנדרים באנרים מקומיים שונים — שחלקם נעלמים אחרי 6 שניות וחלקם נשארים תקועים על המסך עד לרענון.
* **`ConfirmDialog.jsx`:** אינו נסגר בלחיצה על ה־backdrop; אינו חוסם סגירה ב־Escape בזמן `busy === true` (`onCancel` מופעל תמיד); חסר `aria-labelledby` ו־`aria-describedby`.
* **`NotificationPanel.jsx`:** אין העברת פוקוס אוטומטית בפתיחה, אין החזרת פוקוס לפעמון בסגירה, אין Focus Trap במצב מסך־מלא בנייד, ואין כפתור "סמן הכל כנקרא".

---

## פרק ז — נייד, טאבלט ומחשב

*(הערה מתודולוגית: כל הממצאים בפרק זה מבוססים על ניתוח קוד CSS Modules, מדיה־קווריז ומבנה DOM — `CODE`/`INFERRED`. לא בוצעה הרצה חזותית בדפדפן, ולכן התנהגות רינדור בפועל ברוחבים ספציפיים ומקלדת וירטואלית מסומנת כדורשת אימות חי.)*

### 1. נייד (`320px`, `375px`, `390px`, `430px`)
* **סרגל טאבים תחתון שבור למורה (`UX-001` — `CODE`):** ב־`AppShell.module.css:60-100`, מתחת ל־`800px` מוצג `.tabbar` עם `display: flex` ו־`.tab { flex: 1 }`. ב־`TeacherLayout.jsx:6-15` מוגדרים **8 פריטים** (`לוח בקרה`, `תלמידים`, `קורסים`, `כיתות`, `שיעורונים`, `מאגר שאלות`, `מטלות`, `בדיקות`). ברוחב `320px` כל טאב מקבל `40px` בלבד (ב־`375px` — `46.8px`). ללא `overflow-x: auto` או קיבוץ לתפריט "עוד", התוויות בעברית יישברו ל־2–3 שורות, יתנגשו או יגרמו לגלילה אופקית.
* **היעלמות זהות המשתמש בנייד (`UX-021` — `CODE`):** ב־`AppShell.module.css:62`, `.sidebar { display: none; }` מעלים את בלוק `.user` (`profile.full_name` ו־`profile.role`). ב־`.topbar` (שורות 49–58 ב־`AppShell.jsx`) אין הצגה של שם המשתמש או תפקידו.
* **כפתור יציאה מסוכן באזור האגודל/סרגל עליון (`UX-012` — `CODE`):** ב־`AppShell.jsx:51-57`, כפתור היציאה (אייקון בלבד) צמוד לפעמון ההתראות ומתנתק מיד בלחיצה אחת ללא אישור.
* **אזורי לחיצה קטנים מ־44px (`UX-015` — `CODE`):**
  * `.iconBtn` ב־`content.module.css:56` ו־`assignments.module.css:36`: `34×34px` עם `gap: 2px` (ב־`TopicTree` יש 6 כפתורים כאלו בשורה, כולל מחיקה לצמיתות!).
  * `Badge` לחיץ בתוך `<Link>` ב־`StudentHomePage.jsx:84`: גובה `22px` (`Badge.module.css:3`) — מתחת אף למינימום 24×24px של WCAG 2.2 SC 2.5.8!
  * כפתור הסרת קובץ ב־`UploadPanel.jsx:96`: `styles.chip` עם אייקון `12px` (~`20×20px`).
  * כפתורי סרגל הכלים ב־`MarkdownField.module.css:18, 33`: `32×32px` וגובה `28px` למתג עריכה/תצוגה מקדימה.
  * כפתורי פלטת הנוסחאות ב־`MathPanel.module.css:19`: `34×32px`.
  * צ'יפים של תגיות טעות (`review.module.css:69`): `min-height: 34px`; צ'יפים ב־`ImportReviewPage` (`imports/review.module.css:11`): `min-height: 36px`; כפתור סגירת Toast (`Toast.module.css:9`): `32×32px`; `.statusSelect` (`content.module.css:158`): `min-height: 32px`.
* **הסתרת מידע חשוב בנייד (`UX-022` — `CODE`):** ב־`student.module.css:60`, מתחת ל־`560px` מוסתר `.unitMeta` ("נלמדו X מתוך Y") במפת הלמידה של התלמיד.
* **קוד וטבלאות במסכים צרים (`INFERRED` / `NOT TESTED`):**
  * טבלת `ProgressPanel` בעלת עמודות של `min-width: 140px` ללא עמודת שם דביקה — דורשת גלילה אופקית מתמדת תוך איבוד הקשר של שם התלמיד.
  * `ImportReviewPage` (`imports/review.module.css:6`): מתחת ל־`1000px` חלונית הרשימה (`max-height: 70vh; overflow: auto`) יושבת מעל פרטי השאלה ויוצרת אזור גלילה פנימי מעל גלילת העמוד.
  * התנהגות שדות קלט, `CodeMirror` ו־`MathPanel` כאשר המקלדת הווירטואלית פתוחה בנייד: **`NOT TESTED`** (דורש בדיקה פיזית ב־iOS Safari וב־Android Chrome, במיוחד כי `MathPanel` מכבה את המקלדת הווירטואלית של MathLive).

### 2. טאבלט (`768px`, `1024px`)
* **באג חפיפת Toast על סרגל הטאבים ב־`768px` (`UX-023` — `CODE`):** `AppShell.module.css:60` מציג את סרגל הטאבים התחתון עד `max-width: 800px`, בעוד `Toast.module.css:3` מרים את ה־Toast (`bottom: 76px`) רק עד `max-width: 720px`! בטווח **`721px–800px`** (בדיוק רוחב iPad portrait — `768px`), ה־Toast מופיע ב־`bottom: 16px` ומכסה ישירות את סרגל הניווט התחתון.
* **שבירת פריסה ב־`1024px` (`INFERRED`):** ב־`ReviewPage` (`review.module.css:28, 83`), הגריד הדו־טורי (`1.15fr` מול `minmax(320px, 1fr)`) נשאר דו־טורי מעל `1000px`. עם סרגל צד של `232px` וריפוד של `40px`, נשאר לתוכן `752px` בלבד — כך שה־`CodeEditor` (תשובת התלמיד) וטופס המשוב + כרטיס ה־AI נדחסים לשתי עמודות צרות של ~`360px` כל אחת!

### 3. מחשב (`1280px`, `1440px`, `1920px`)
* **רוחב תוכן מקסימלי אחיד (`tokens.css:49`):** `--content-max: 1080px` נוח לקריאה ולטפסים, אך במסכי עבודה עתירי־עמודות כמו `ImportReviewPage` (שמנסה להציג רשימת מועמדים של `300px` + 2 עמודות של PDF וטופס עריכה מעל `1400px` ב־`imports/review.module.css:30`!) ההגבלה של `AppShell` ל־`1080px` חונקת את התצוגה התלת־עמודתית גם במסך `1920px` (`CODE` + `INFERRED`).
* **גלילה פנימית לכודה ב־`ReviewPage` (`review.module.css:137` — `CODE`):** מעל `1000px`, `.formCard` מקבל `position: sticky; max-height: calc(100vh - var(--space-8, 2rem)); overflow-y: auto` (אגב, `--space-8` אינו קיים ב־`tokens.css`). הדבר יוצר תיבת גלילה פנימית נפרדת בתוך הדף הנגלל — חיכוך מוכר בגלילת עכבר/טראקפד.

---

## פרק ח — נראות, עקביות ונגישות

### 1. טיפוגרפיה עברית, RTL והיררכיה חזותית
* **נקודות חוזק:** גופן `Rubik` בעברית, `line-height: 1.6` כללי ו־`1.75` ב־Markdown, שימוש עקבי ב־Logical Properties (`margin-inline`, `padding-inline`, `border-inline-start`), ובידוד דו־כיווני מדויק (`\u2066...\u2069` לשמות שפות ב־`he.js:438`, `dir="ltr"` ו־`unicode-bidi: isolate` ב־KaTeX ובקוד).
* **בעיות עקביות שפה ומונחים (`UX-020`, `UX-024` — `CODE`):**
  * הדלפת כלי פיתוח לממשק מורים: `"העתקת נושאי הקורס ל־Claude"` ב־`CoursePage.jsx:72-75` (`he.js:442-445`).
  * ערבוב מונחים: `"קורסים"` בניווט המורה מול `"מקצועות"` בניווט התלמיד ובטופס העלאת השיעורונים (`UploadPanel.jsx:123` — `t.subject`).
  * מחרוזות קשיחות ב־JSX במקום ב־`he.js`: `"אימייל"`, `"סיסמה"`, `"כניסה"` ב־`JoinPage.jsx:63-69`, `"פג תוקף"` ב־`JoinLinkPanel.jsx:53`.
* **חוסר אחידות ברכיבים (`UX-025` — `CODE`):**
  * `StudentsPage.jsx:75` משתמש ב־`<span className={styles.badge}>` מותאם אישית ממש ליד `<Badge>` הרשמי (שורה 73).
  * 3 סגנונות שונים לבאנרי הצלחה (`.flash`, `.successNote`, `.success`) לצד `ToastHost`.
  * חוסר אחידות בחיצי "חזרה": `CoursePage`, `AssignmentPage`, `QuestionEditorPage`, `ReviewPage`, `WorkspacePage`, `LessonDetailPage` משתמשים ב־`ChevronRight`, בעוד `ImportsListPage`, `NewImportPage`, `ImportRunPage`, `ImportReviewPage` משתמשים ב־`ArrowRight`.

### 2. צבעים וניגודיות (חישוב WCAG 2.2 מדויק על `tokens.css`)
* **ניגודיות טקסט (SC 1.4.3 — דרישה 4.5:1):** **עובר במלואו (`CODE`).** לדוגמה: `--text` על `--surface` = `13.61:1`, `--text-muted` על `--surface` = `5.36:1`, `--text-muted` על `--surface-sunken` = `4.75:1`, `--mint-700` על `--mint-50` = `4.74:1`, לבן על `--primary` = `5.96:1`, לבן על `--danger` = `6.13:1`.
* **ניגודיות רכיבי UI וגבולות (SC 1.4.11 — דרישה 3:1):** **נכשל (`UX-019` — `CODE`).**
  * `--border` (`#E2E5EE`) על `--surface` (`#FFFFFF`) = **`1.26:1`** (מתחת ל־3:1). משמש כגבול של כל שדות הקלט (`TextField`, `TextArea`, `Select`), כפתורי `outline` ותיבות בחירה.
  * `--lavender-200` (`#D9D4FF`) על `--surface` (`#FFFFFF`) = **`1.42:1`** (מתחת ל־3:1). משמש להדגשת `hover` וטבעת `box-shadow` בפוקוס של שדות קלט.

### 3. נגישות לפי WCAG 2.2 AA

| קריטריון WCAG 2.2 | ממצא | סטטוס / ראיה | מקור בקוד |
| :--- | :--- | :--- | :--- |
| **2.1.1 Keyboard (A)** | כפתור שחזור גיבוי מזהים עוטף `<input type="file" hidden>` בתוך `<label>` — לא ניתן להגיע אליו ב־Tab או להפעילו במקלדת. | כשל (`CODE`) | `IdentityBackupCard.jsx:64-67` |
| **1.3.1 Info & Relationships (A)** | `<main>` מקונן בתוך `<main>` של `AppShell` (שני ציוני דרך `main` בדף התרגול). | כשל (`CODE`) | `AppShell.jsx:60` + `WorkspacePage.jsx:201` |
| **2.4.1 Bypass Blocks (A)** | אין קישור "דלג לתוכן הראשי" (Skip Link) בראש `AppShell`. | כשל (`CODE`) | `AppShell.jsx:21-62` |
| **4.1.2 Name, Role, Value (A)** | `VerdictPicker` מגדיר `role="radiogroup"` / `role="radio"` ללא תמיכת מקשי חיצים או roving tabindex; `ConfirmDialog` חסר `aria-labelledby`/`aria-describedby`; `TextArea` אינו מקשר שגיאה ב־`aria-describedby`; `Select` ללא תמיכת שגיאה נגישה. | כשל (`CODE`) | `VerdictPicker.jsx:15-24`, `ConfirmDialog.jsx:18`, `TextArea.jsx:12`, `Select.jsx:10` |
| **2.4.3 Focus Order (A)** | `NotificationPanel` (`role="dialog"`) אינו מעביר פוקוס בפתיחה, אינו מחזיר פוקוס בסגירה ואינו לוכד פוקוס במסך מלא בנייד. | כשל (`CODE`) | `NotificationBell.jsx:51-62`, `NotificationPanel.jsx:16` |
| **2.5.8 Target Size Minimum (AA)** | מטרות לחיצה מתחת ל־`24×24px`: צ'יפי קורסים לחיצים (`22px` גובה) וכפתור הסרת קובץ ב־`UploadPanel` (~`20×20px`). | כשל (`CODE`) | `StudentHomePage.jsx:84`, `Badge.module.css:3`, `UploadPanel.jsx:96` |
| **1.4.11 Non-text Contrast (AA)** | גבולות שדות קלט וכפתורי outline (`#E2E5EE` על `#FFFFFF` = `1.26:1`). | כשל (`CODE`) | `tokens.css:9, 15`, `TextField.module.css:6` |
| **2.3.3 / Reduced Motion** | כיבוד `prefers-reduced-motion: reduce` מוגדר גלובלית וב־`Collapsible`/`Toast`/`TopicTree`. | עובר (`CODE`) | `global.css:46-51` |
| **1.4.4 Resize Text / Screen Reader** | הגדלת טקסט ל־200% וקריאה חיה ב־NVDA/VoiceOver. | `NOT TESTED` | דורש בדיקה ידנית בדפדפן חי |

---

## פרק ט — חוויית טעינה, תגובתיות ומעברים

### 1. בעיית השורש: `useAsync.js` מוחק תוכן קיים בכל רענון (`reload()`)
בקובץ `src/lib/useAsync.js:12-14`:
```js
const load = useCallback(async () => {
  const id = ++requestId.current;
  setState((s) => ({ ...s, status: 'loading', error: null }));
```
למרות ש־`data` הקודם נשמר ב־state, המעבר של `status` ל־`'loading'` גורם לכל מסך שבודק `status === 'loading'` (או `status === 'ready'`) **למחוק את התוכן ולהחליפו בספינר**, תוך איבוד גלילה, מצב מקומי ופוקוס:
* **כשל קריטי ב־`LessonsPage.jsx:25-29` (`UX-002`):** `<UploadPanel>` מרונדר רק כש־`!loading`. שמירת שיעורון אחד קוראת ל־`list.reload()`, מנתקת את `UploadPanel` ומוחקת את כל שאר הקבצים הממתינים בתור ההעלאה!
* **כשל חמור ב־`AssignmentPage.jsx:60, 184, 188` (`UX-003`):** המפתחים תיקנו את `QuestionsPanel` (שורה 177 — תנאי על `qQ.data`), אך השאירו את `StudentsPanel` (שורה 184) ו־`ProgressPanel` (שורה 188) תלויים ב־`status === 'ready'`, ואת כל הדף תלוי ב־`aQ.status === 'loading'` (שורה 60). התוצאה: כל סימון צ'קבוקס של תלמיד מנתק ומקפיץ את העמוד, ושמירת פרטים מוחקת את כל הדף לספינר.
* **קיפול תגובות ב־`ClassBoard.jsx:69, 197` (`UX-004`):** הוספת תגובה, מחיקת תגובה או הצמדת פוסט קוראת ל־`posts.reload()`, מחליפה את הלוח בספינר ומוחקת את מצב `showComments` הפתוח של הפוסט!
* **מחיקת מסך מלאה ב־`LessonDetailPage.jsx:30` וב־`StudentsPage.jsx:53`:** כל שינוי קטן (סימון גישה מוקדמת לכיתה, ארכוב תלמיד) מוחק את העמוד או הרשימה ומחזיר את הגלילה למעלה.

### 2. הבהובי "ריק כוזב" (False-Empty Flash) וקפיצות פריסה
* **`StudentHomePage.jsx:29-32, 48, 64` (`UX-029`):** בזמן ש־`libQ` ו־`assignmentsQ` נטענים, המערכים `upcoming` ו־`nowLearning` ריקים — והממשק מציג `"אין הגשות קרובות"` ו־`"אין נושאים פעילים כרגע"`, ואז פתאום דוחף פנימה כרטיסים ומקפיץ את הדף.
* **`LibraryPage.jsx:19-41` (`UX-029`):** ל־`lq` (`fetchStudentLessons`) אין מצב טעינה — הנושאים נטענים ראשונים, ורק אחר כך השיעורונים קופצים מעליהם.
* **`TeacherHomePage.jsx:44-57` (`UX-028`):** ל־`coursesQ` ו־`countQ` אין מצב טעינה או שגיאה — האריחים מופיעים בהפתעה רק לאחר השלמת השאילתה.

### 3. חוסר משוב לפעולות ומרוץ שמירה אוטומטית
* **`Button.jsx:18-24` (`UX-033`):** `loading={true}` אינו מציג אייקון ספינר. כפתורים ללא החלפת טקסט נראים פשוט "אפורים/מושבתים" ללא אינדיקציה שמתבצעת פעולה.
* **`WorkspacePage.jsx:131-132, 209, 298-301` (`UX-008`):** ניתוק `AnswerEditor` במעבר בין שאלות מפסיק את מנגנון ה־retry של `useAutosave` ומנקה את `flushRefs`, כך שהגשת מטלה עלולה להגיש טיוטה ישנה של שאלה אחרת.
* **המלצות ממוקדות:** הוספת שדה `isRefreshing` ל־`useAsync` (שומר את `status: 'ready'` ברענון רקע), הוספת Skeleton מינימלי לכרטיסי הבית והרשימות, עדכון אופטימיסטי לסימון תלמידים ב־`StudentsPanel` ולתגובות ב־`ClassBoard`, וספינר מובנה ב־`Button` כש־`loading={true}`.

---

## פרק י — רשימת כל הליקויים

| מזהה | מסך / רכיב | תיאור | השפעה | חומרה | שכיחות | ראיה | מקור | תיקון מומלץ | מאמץ משוער |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **UX-001** | `AppShell` / `TeacherLayout` (נייד) | סרגל הטאבים התחתון דוחס 8 פריטי ניווט לשורה אחת (`flex: 1`) ללא גלילה או תפריט "עוד". | בלתי שמיש למורה בנייד (320–430px): טאבים צרים (~40px), שבירת שורות ולחיצות שגויות. | **Critical** | גבוהה | `CODE` | `TeacherLayout.jsx:6-15`, `AppShell.module.css:85-100` | צמצום ל־4 יעדים ראשיים + כפתור "עוד" הפותח גיליון/מגירה לשאר המסכים. | בינוני |
| **UX-002** | `LessonsPage` / `UploadPanel` | שמירת שיעורון אחד מפעילה `list.reload()` שגורם ל־`loading=true` ומנתק את `UploadPanel` מה־DOM. | איבוד מיידי של כל שאר השיעורונים הממתינים בתור העלאה מרובת־קבצים (גם ב"שמור הכל"). | **Critical** | גבוהה | `CODE` | `LessonsPage.jsx:17, 25-29`, `UploadPanel.jsx:54-57` | השארת `UploadPanel` מרונדר מחוץ לתנאי `loading`, ושימוש ברענון רקע (stale-while-revalidate). | קטן |
| **UX-003** | `AssignmentPage` (`StudentsPanel`, `ProgressPanel`, `aQ`) | `StudentsPanel` ו־`ProgressPanel` מתנתקים מה־DOM בכל `reload()`, ושמירת פרטים מוחקת את כל הדף לספינר. | בכל סימון תלמיד במטלה הפאנל נעלם וקופץ — 30 קפיצות מסך בכיתה שלמה ואיבוד גלילה. | **Critical** | גבוהה | `CODE` | `AssignmentPage.jsx:60, 184-190`, `useAsync.js:14` | התניית רינדור ב־`data` (לא `status==='ready'`) והוספת `isRefreshing` ל־`useAsync`. | קטן |
| **UX-004** | `ClassBoard` | כל הוספת תגובה, מחיקת תגובה, עריכה או הצמדה מפעילה `posts.reload()` שמוחקת את הלוח לספינר ומקפלת תגובות פתוחות. | חוויה קטועה ומתסכלת למורה ולתלמיד המנהלים שיח בלוח הכיתה. | **High** | גבוהה | `CODE` | `ClassBoard.jsx:69, 74, 119, 197` | שמירת הלוח מרונדר בעת רענון (`posts.data` קיים) ועדכון מקומי/שמירת מצב `showComments`. | קטן |
| **UX-005** | `TeacherClassesPage` / `ClassesPanel` / `JoinLinkPanel` / `RosterPanel` | מסך "כיתות" לא מאפשר יצירת כיתה, רשימת תלמידים או TeacherApp; `RosterPanel` מוחבא בתוך `JoinLinkPanel` בתוך אקורדיון סגור בקורס. | מורים לא מוצאים היכן ליצור כיתה או להעלות רשימת תלמידים (5–7 קליקים מיותרים). | **High** | גבוהה | `CODE` | `TeacherClassesPage.jsx:13-44`, `ClassesPanel.jsx:45, 90`, `JoinLinkPanel.jsx:77` | הפיכת `/teacher/classes` למוקד ניהול כיתות מלא והפרדת `RosterPanel` מ־`JoinLinkPanel`. | גדול |
| **UX-006** | `ImportsListPage` / `QuestionBankPage` | מסך רשימת הייבואים (`/teacher/questions/import`) אינו מופיע בניווט הראשי ולא במאגר השאלות (שמקשר ל־`/import/new`). | מורה שעזב ייבוא PDF באמצע לא יודע איך לחזור אליו בלי לעקוף דרך "ייבוא חדש" → "חזרה". | **High** | בינונית | `CODE` | `TeacherLayout.jsx:6-15`, `QuestionBankPage.jsx:112`, `NewImportPage.jsx:106` | קישור כפתור מאגר השאלות ל־`/teacher/questions/import` (או הוספת קישור ייעודי לייבואים פעילים). | קטן |
| **UX-007** | `CoursePage` | כל 5 פאנלי ה־`Collapsible` סגורים כברירת מחדל (`defaultOpen={false}`) ול־4 מהם אין מונה פריטים (`meta`). | פתיחת קורס מציגה 5 פסים סגורים ללא מידע על מצב הקורס ומחייבת קליקים מיותרים. | **Medium** | גבוהה | `CODE` | `ClassesPanel.jsx:45`, `TopicTree.jsx:171`, `EnrollmentPanel.jsx:80`, `MistakeTagsPanel.jsx:107` | הוספת `meta` עם ספירת פריטים לכל פאנל ופתיחת `TopicTree` כברירת מחדל. | קטן |
| **UX-008** | `WorkspacePage` (`AnswerEditor` / `useAutosave`) | מעבר בין שאלות מנתק את `AnswerEditor`, מאפס את `flushRefs` ומפסיק retry; הגשת מטלה עלולה לשלוח תוכן ישן. | סיכון לאיבוד תשובת תלמיד בהגשת מטלה אם הייתה הפרעת רשת בשאלה קודמת. | **Critical** | נמוכה | `CODE` | `WorkspacePage.jsx:109, 131-132, 209, 298-301`, `useAutosave.js:95-99` | שמירת טיוטות מקומית וביצוע `saveAnswer` ישיר על `answers[aqId].content` לפני `submitAnswer` אם שונה מ־`serverContent`. | בינוני |
| **UX-009** | `WorkspacePage` (`AnswerEditor`) | לתלמיד אין `MathPanel` בשאלות טקסט/מתמטיקה ואין כפתור "איפוס לקוד התחלתי" בשאלות קוד. | תלמידי מתמטיקה לא יכולים להקליד נוסחאות; תלמידי מדמ"ח שמחקו קוד התחלתי נתקעים. | **High** | גבוהה | `CODE` | `WorkspacePage.jsx:286, 324-330` | הוספת כפתור "איפוס לקוד התחלתי" (עם אישור) ושילוב `MarkdownField`/כפתור נוסחאות בשאלות טקסט. | בינוני |
| **UX-010** | `WorkspacePage` | הוראות המטלה (`instructions_md`) סגורות כברירת מחדל בתוך `<details>` ללא `open`. | תלמידים צעירים עלולים לפספס הנחיות חשובות של המורה לפני תחילת הפתרון. | **Medium** | גבוהה | `CODE` | `WorkspacePage.jsx:171-176` | פתיחת `<details open>` כברירת מחדל (או זכירת קיפול ב־`sessionStorage`). | קטן |
| **UX-011** | `WorkspacePage` | כפתור הגשה מושבת לא מציין אילו שאלות חסרות, ול־4 מצבי הסטפר אין מקרא; פער אפשרי בין `draft` ל־`isQuestionAnswered`. | בלבול לתלמיד שמנסה להגיש ולא מבין איזו שאלה חוסמת אותו. | **High** | גבוהה | `CODE` | `WorkspacePage.jsx:178-197, 247-265` | הצגת קישורים ישירים לשאלות שטרם נענו בתוך `submitBox` והוספת מקרא קומפקטי לסטפר. | קטן |
| **UX-012** | `AppShell` | כפתור היציאה (אייקון בלבד) מנתק מיד ללא אישור, ובנייד צמוד לפעמון ההתראות. | לחיצה מקרית באגודל מנתקת את המשתמש ועלולה לגרום לאובדן עבודה. | **High** | בינונית | `CODE` | `AppShell.jsx:42-45, 53-56` | הוספת `ConfirmDialog` ליציאה (או העברה לתפריט פרופיל משתמש). | קטן |
| **UX-013** | רכיבים מרובים (7 מסכים) | פעולות הרסניות מתבצעות מיד ללא אישור: מחיקת וריאנט, הסרת תלמיד מכיתה/קורס/רשימה, מחיקת תגובה, ארכוב/שחזור שיעורון (שמאפס התקדמות!). | מחיקה מקרית של עבודת מורה (וריאנט/תגובות) או איפוס התקדמות תלמידים בשיעורון. | **High** | בינונית | `CODE` | `VariantsPanel.jsx:191`, `ClassesPanel.jsx:65`, `EnrollmentPanel.jsx:103`, `RosterPanel.jsx:90`, `ClassBoard.jsx:88`, `LessonDetailPage.jsx:59-93` | עטיפת כל פעולה הרסנית או מאפסת־נתונים ב־`ConfirmDialog` אחיד. | בינוני |
| **UX-014** | `QuestionEditorPage` | אין הגנת `useBlocker` על ניווט פנימי עם שינויים שלא נשמרו, ושמירה תמיד זורקת חזרה למאגר השאלות. | איבוד עבודה בלחיצה מקרית על התפריט, וחיכוך בעבודה על וריאנטים או חזרה ממטלה. | **High** | בינונית | `CODE` | `QuestionEditorPage.jsx:105-110, 152` | הוספת חסימת ניווט פנימי (`useBlocker`) ואפשרות "שמור והישאר" או חזרה למטלה כשמגיעים מ־`BlockersPanel`. | בינוני |
| **UX-015** | רכיבים מרובים (נייד ונגישות) | מטרות לחיצה מתחת ל־44px (ואף מתחת ל־24px ב־WCAG 2.5.8): צ'יפי קורס (`22px`), כפתור הסרת קובץ (~`20px`), `.iconBtn` (`34px` עם `gap: 2px`), סרגל `MarkdownField` (`32px`/`28px`). | לחיצות שגויות בנייד (במיוחד ליד פח אשפה ב־`TopicTree`) וכשל WCAG 2.2 SC 2.5.8. | **High** | גבוהה | `CODE` | `Badge.module.css:3`, `StudentHomePage.jsx:84`, `UploadPanel.jsx:96`, `content.module.css:56`, `MarkdownField.module.css:18,33` | הגדלת כלל יעדי הלחיצה ל־`44×44px` בנייד (או הרחבת hit-area עם `::before` כמו ב־`SegmentedControl`) ומרווח `8px` בין כפתורים. | בינוני |
| **UX-016** | `IdentityBackupCard` | `<input type="file" hidden>` בתוך `<label>` אינו נגיש למקלדת (`display: none`). | משתמשי מקלדת וקוראי מסך אינם יכולים להפעיל שחזור גיבוי (כשל WCAG 2.1.1). | **Medium** | נמוכה | `CODE` | `IdentityBackupCard.jsx:64-67` | החלפה ל־`<Button onClick={() => ref.current?.click()}>` בדומה ל־`RosterPanel.jsx:76`. | קטן |
| **UX-017** | `WorkspacePage` / `AppShell` | `<main>` מקונן בתוך `<main>` ב־`WorkspacePage`, והיעדר Skip Link ב־`AppShell`. | פגיעה בניווט ציוני דרך של קוראי מסך ומשתמשי מקלדת (WCAG 1.3.1, 2.4.1). | **Medium** | גבוהה | `CODE` | `WorkspacePage.jsx:201`, `AppShell.jsx:21-62` | החלפת `<main>` הפנימי ב־`<div>` והוספת קישור "דלג לתוכן הראשי" בראש `AppShell`. | קטן |
| **UX-018** | `Toast` | `ToastHost` מציג אייקון `<CheckCircle2>` (וי הצלחה) גם כאשר `kind === 'error'`. | מסר חזותי סותר בהודעות שגיאה (בעיקר למשתמשים עם עיוורון צבעים). | **Medium** | בינונית | `CODE` | `Toast.jsx:34-35` | החלפת האייקון ל־`<AlertCircle />` כאשר `t.kind === 'error'` ושימוש ב־`role="alert"` לשגיאות. | קטן |
| **UX-019** | `tokens.css` / שדות קלט | ניגודיות גבולות `--border` (`#E2E5EE`) ו־`--lavender-200` (`#D9D4FF`) על לבן היא `1.26:1` ו־`1.42:1`. | כשל WCAG 2.2 SC 1.4.11 (נדרש 3:1); שדות קלט וכפתורי outline קשים לזיהוי במסכים בהירים או לבעלי לקות ראייה. | **Medium** | גבוהה | `CODE` | `tokens.css:9, 15`, `TextField.module.css:6` | הגדרת טוקן `--border-control` כהה יותר (למשל `#8B91A5`, יחס ≥3.1:1 על לבן) לשדות וכפתורי outline. | קטן |
| **UX-020** | `CoursePage` / `he.js` | כפתור בולט בכותרת כל קורס: `"העתקת נושאי הקורס ל־Claude"`. | מונח פנימי/טכני זר למורים שפוגע בתחושת מוצר SaaS מקצועי. | **Medium** | גבוהה | `CODE` | `CoursePage.jsx:72-75`, `he.js:442-445` | שינוי התווית לניסוח ניטרלי ("ייצוא עץ נושאים") והעברה לתפריט משני. | קטן |
| **UX-021** | `AppShell` (נייד) | `.sidebar` מוסתר בנייד ומעלים לחלוטין את שם המשתמש ותפקידו. | משתמש בנייד (במיוחד במכשיר משותף) אינו רואה באיזה חשבון הוא מחובר. | **Medium** | גבוהה | `CODE` | `AppShell.jsx:37-58`, `AppShell.module.css:62` | הצגת אווטאר/ראשי תיבות או תפריט פרופיל ב־`topbar` בנייד הכולל שם, תפקיד וכפתור יציאה. | קטן |
| **UX-022** | `SubjectMapPage` | הסתרת `.unitMeta` בנייד (`<= 560px`), נושאים שאינם לחיצים, ואקורדיון מותאם אישית שסותר את `Collapsible`. | התלמיד בנייד מאבד את מונה ההתקדמות, ולא יכול לקפוץ מנושא לשיעורונים/מטלות שלו. | **Medium** | בינונית | `CODE` | `SubjectMapPage.jsx:14-49`, `student.module.css:60` | שמירת `.unitMeta` בשורה שנייה בנייד, שימוש ב־`Collapsible` אחיד וקישור נושאים לשיעורונים זמינים. | בינוני |
| **UX-023** | `Toast` / `AppShell` (טאבלט 721–800px) | חוסר התאמה בין breakpoints (`800px` ב־`AppShell` מול `720px` ב־`Toast.module.css`). | ברוחב טאבלט (768px) הודעות Toast מכסות את סרגל הטאבים התחתון. | **Medium** | נמוכה | `CODE` | `Toast.module.css:3`, `AppShell.module.css:60` | יישור `@media (max-width: 800px)` ב־`Toast.module.css:3`. | קטן |
| **UX-024** | `he.js` / `JoinPage` / `UploadPanel` | ערבוב מונחים (`קורסים` מול `מקצועות`) ומחרוזות עברית קשיחות ב־JSX במקום ב־`he.js`. | פגיעה בעקביות המינוח וקושי בתחזוקה. | **Low** | בינונית | `CODE` | `JoinPage.jsx:63-69`, `JoinLinkPanel.jsx:53`, `UploadPanel.jsx:123` | העברת כל המחרוזות ל־`he.js` והאחדת מינוח עקבי (מורה ותלמיד). | קטן |
| **UX-025** | מערכתי (UI) | חוסר אחידות ברכיבים: 3 סוגי באנרי הצלחה לצד `Toast`, `<select>` גולמי ב־`JoinPage`/`StudentBoardPage`, `<textarea>` לקוד ב־`ImportReviewPage`, `.badge` כפול ב־`StudentsPage`, וחיצי חזרה שונים. | תחושה של אוסף מסכים נפרדים במקום מערכת עיצוב אחידה. | **Medium** | גבוהה | `CODE` | `JoinPage.jsx:89`, `StudentBoardPage.jsx:23`, `ImportReviewPage.jsx:317`, `StudentsPage.jsx:75`, `ImportsListPage.jsx:33` | החלפה לרכיבי הליבה (`<Select>`, `<CodeEditor>`, `<Badge>`, `showToast`, `ChevronRight`). | בינוני |
| **UX-026** | `ProgressPanel` / `assignments.module.css` | הגדרת `.linkBtn` כפולה ב־CSS דורסת את הקישור העדין והופכת את כפתור "רענן" לכפתור Primary סגול ענק. | רעש חזותי והיררכיית כפתורים שגויה בטבלת ההתקדמות. | **Medium** | בינונית | `CODE` | `assignments.module.css:11, 103`, `ProgressPanel.jsx:33` | הפרדת שם המחלקה (למשל `.textLinkBtn` מול `.primaryLinkBtn`) או שימוש ב־`<Button variant="ghost">`. | קטן |
| **UX-027** | `AssignmentPage` (`StudentsPanel`) | אין כפתור "בחר כיתה" או "בחר הכל" בשיוך תלמידים למטלה — בחירה ידנית תלמיד־תלמיד בלבד. | עבודה סיזיפית של 30–40 קליקים לכל מטלה וסיכון לשכוח תלמיד. | **High** | גבוהה | `CODE` | `AssignmentPage.jsx:410-452` | הוספת בחירה מהירה לפי כיתה וכפתורי "בחר הכל / נקה הכל" עם שמירה באצווה. | בינוני |
| **UX-028** | `TeacherHomePage` | חסרים ווידג'טים תפעוליים קריטיים (בדיקות ממתינות, מטלות פעילות, כיתות), וחסרים מצבי טעינה/שגיאה ל־`coursesQ` ו־`countQ`. | לוח הבקרה אינו משרת את סדר היום של המורה וגורם לקפיצת פריסה בטעינה. | **High** | גבוהה | `CODE` | `TeacherHomePage.jsx:14-60` | הוספת כרטיס "ממתין לבדיקה" בראש הדף, כרטיסי מטלות וכיתות, וטעינה אחידה. | בינוני |
| **UX-029** | `StudentHomePage` / `LibraryPage` | הצגת הודעות "אין הגשות / אין נושאים" בזמן טעינה (false-empty), ושיעורונים כטקסט לא לחיץ בחלק התחתון של `LibraryPage`. | בלבול לתלמיד שרואה "ריק" לשנייה ואז קפיצה; תסכול מניסיון ללחוץ על שם שיעורון לא לחיץ. | **Medium** | גבוהה | `CODE` | `StudentHomePage.jsx:29-65`, `LibraryPage.jsx:39-75` | הצגת מצב טעינה/Skeleton לפני בדיקת `length === 0`, ואיחוד `LibraryPage` לתצוגה אחת עם קישורים לחיצים. | בינוני |
| **UX-030** | `StudentsPage`, `AssignmentsPage`, `LessonsPage`, `ReviewQueuePage`, `QuestionBankPage` | היעדר חיפוש, סינון ומיון ב־4 מסכי ניהול מרכזיים, והיעדר דפדוף מעבר ל־`LIST_LIMIT` במאגר השאלות. | פגיעה קשה ביעילות מורים עם עשרות תלמידים, מטלות והגשות. | **High** | גבוהה | `CODE` | `StudentsPage.jsx`, `AssignmentsPage.jsx`, `LessonsPage.jsx`, `ReviewQueuePage.jsx`, `QuestionBankPage.jsx:192` | הוספת סרגל חיפוש וסינון אחיד במסכי הרשימות ודפדוף/"טען עוד" במאגר השאלות. | גדול |
| **UX-031** | `InviteStudentForm` / `students.module.css` | כאשר `multiLanguage` פעיל (`data-with-language`), הטופס מרנדר 4 שדות בגריד של 3 עמודות (`1fr 1fr auto`). | כפתור ההזמנה נופל לשורה חדשה בצורה שבורה ולא מיושרת. | **Low** | נמוכה | `CODE` | `InviteStudentForm.jsx:60-74`, `students.module.css:9-15` | הוספת חוק `.inviteForm[data-with-language] { grid-template-columns: 1fr 1fr 160px auto; }`. | קטן |
| **UX-032** | `FeedbackForm` / `ReviewPage` | כפתור "תצוגה מקדימה" כפול מתחת ל־`MarkdownField`; גלילה פנימית לכודה ב־`formCard` (עם `--space-8` לא קיים); ו־`sendBox` לא מפרט אילו שאלות חסרות. | עומס חזותי, בלבול בין שתי תצוגות מקדימות, וקושי לאתר שאלה שחסרה הכרעה. | **Medium** | גבוהה | `CODE` | `FeedbackForm.jsx:125-130`, `ReviewPage.jsx:231-244`, `review.module.css:137` | הסרת כפתור התצוגה המקדימה הכפול, תיקון ה־sticky scroll, והוספת קישורים לשאלות הלא־מוכנות ב־`sendBox`. | קטן |
| **UX-033** | `Button` | `loading={true}` אינו מרנדר ספינר חזותי אלא רק משבית את הכפתור. | המשתמש לא מקבל משוב חזותי ברור שבקשה רצה בכפתורים שאינם מחליפים טקסט. | **Medium** | גבוהה | `CODE` | `Button.jsx:18-24` | הצגת `<Loader2 className={styles.spin} size={18} aria-hidden="true" />` במקום האייקון כש־`loading` אמת. | קטן |
| **UX-034** | `ConfirmDialog` | אין סגירה בלחיצה על הרקע, אין `aria-labelledby`, ולחיצת Escape בזמן `busy` מפעילה `onCancel`. | סיכון לסגירת דיאלוג באמצע מחיקה, וחוויית מודאל חסרה ונגישות חלקית. | **Medium** | בינונית | `CODE` | `ConfirmDialog.jsx:17-28` | חסימת `onCancel` כש־`busy`, הוספת `aria-labelledby`/`aria-describedby` וסגירה ב־backdrop click כשלא `busy`. | קטן |
| **UX-035** | `NotificationPanel` / `NotificationBell` | אין ניהול פוקוס (כניסה/יציאה/לכידה בנייד), ואין כפתור "סמן הכל כנקרא". | כשל נגישות למשתמשי מקלדת/קוראי מסך וקושי בניהול התראות מרובות. | **Medium** | בינונית | `CODE` | `NotificationBell.jsx:51-62`, `NotificationPanel.jsx:14-22` | הוספת focus management + החזרת פוקוס לפעמון, נעילת גלילת גוף בנייד, וכפתור "סמן הכל כנקרא". | בינוני |
| **UX-036** | `VerdictPicker`, `TextArea`, `Select`, `MathPanel` | `VerdictPicker` חסר חיצים ו־roving tabindex; `TextArea`/`Select` חסרים קישור שגיאה נגיש; `MathPanel` משתמש ב־`name="mathkind"` קשיח. | כשלי נגישות מקלדת וקוראי מסך, והתנגשות רדיו פוטנציאלית בפתיחת 2 פאנלי נוסחאות. | **Medium** | בינונית | `CODE` | `VerdictPicker.jsx:15-24`, `TextArea.jsx:12`, `Select.jsx:10`, `MathPanel.jsx:122` | השוואת `VerdictPicker` לדפוס `SegmentedControl`, השלמת `error`/`aria-describedby` ב־`TextArea`/`Select`, ו־`useId()` ב־`MathPanel`. | קטן |
| **UX-037** | `LoginPage` / `SetPasswordPage` / `JoinPage` | אין כפתור הצגה/הסתרה של סיסמה, וב־`JoinPage` אין מחוון שלבים לתהליך ההצטרפות. | קושי הקלדה בנייד לתלמידים צעירים וחוסר התמצאות בתהליך רב־שלבי. | **Medium** | גבוהה | `CODE` | `LoginPage.jsx:89`, `SetPasswordPage.jsx:55`, `JoinPage.jsx:64, 210-254` | הוספת מתג "הצג/הסתר סיסמה" ב־`TextField` (ל־`type="password"`) ומחוון שלבים (1–3) ב־`JoinPage`. | קטן |
| **UX-038** | `ProgressPanel` / `ImportReviewPage` / `TaSyncPanel` | עמודת שם התלמיד ב־`ProgressPanel` לא מקובעת בגלילה; `ImportReviewPage` כלוא ב־`1080px`; `TaSyncPanel` מרנדר שורות diff ב־`memberList` אופקי. | איבוד הקשר בגלילה רוחבית, צפיפות מיותרת במסכי מחשב רחבים, ורשימת סנכרון מבולגנת. | **Medium** | בינונית | `CODE` | `assignments.module.css:53-56`, `tokens.css:49`, `imports/review.module.css:30`, `TaSyncPanel.jsx:66` | `position: sticky; inset-inline-start: 0` לשמות תלמידים, `wide` layout ל־`ImportReviewPage`, ורשימה אנכית ב־`TaSyncPanel`. | קטן |

---

## פרק יא — תיקונים מהירים (Quick Wins)

להלן 16 תיקונים קונקרטיים בעלי מאמץ פיתוח קטן ותועלת מיידית ומורגשת:

1. **תיקון ניתוק `UploadPanel` ב־`LessonsPage.jsx:25-29` (`UX-002`):** הוצאת `<UploadPanel>` מחוץ לתנאי `!loading` — מונע מיידית איבוד קבצים בתור ההעלאה. *(מאמץ: קטן)*
2. **תיקון ניתוק `StudentsPanel` ו־`ProgressPanel` ב־`AssignmentPage.jsx:184-190` (`UX-003`):** החלפת תנאי `status === 'ready'` בבדיקת קיום `data` (בדיוק כפי שנעשה ב־`QuestionsPanel`) — מבטל 30 קפיצות עמוד בעת שיוך תלמידים. *(מאמץ: קטן)*
3. **תיקון אייקון השגיאה ב־`Toast.jsx:35` (`UX-018`):** הצגת `<AlertCircle />` במקום `<CheckCircle2 />` כאשר `kind === 'error'` — מתקן סתירה חזותית מבלבלת. *(מאמץ: קטן)*
4. **יישור Breakpoint של `Toast.module.css:3` ל־`800px` (`UX-023`):** מונע חפיפה בין הודעות Toast לסרגל הטאבים התחתון בטאבלטים (721–800px). *(מאמץ: קטן)*
5. **תיקון התנגשות `.linkBtn` ב־`assignments.module.css:11, 103` (`UX-026`):** מחזיר את כפתור "רענן" ב־`ProgressPanel` לעיצוב משני תקין. *(מאמץ: קטן)*
6. **הוספת ספינר מובנה ב־`Button.jsx` כש־`loading={true}` (`UX-033`):** מספק משוב מיידי בכל עשרות הכפתורים במערכת בשינוי אחד. *(מאמץ: קטן)*
7. **הסרת כפתור התצוגה המקדימה הכפול ב־`FeedbackForm.jsx:127-130` (`UX-032`):** מנקה בלבול מיותר במסך בדיקת ההגשות. *(מאמץ: קטן)*
8. **שינוי קישור הייבוא ב־`QuestionBankPage.jsx:112` ל־`/teacher/questions/import` (`UX-006`) + הורדת היררכיה ל־`secondary`:** מנגיש מיד את רשימת הייבואים הפעילים ומתקן תחרות בין שני כפתורי Primary. *(מאמץ: קטן)*
9. **החלפת `<main>` המקונן ב־`WorkspacePage.jsx:201` ל־`<div>` והוספת Skip Link ב־`AppShell.jsx` (`UX-017`):** מתקן שני כשלי WCAG 2.2 Level A בתוך דקות. *(מאמץ: קטן)*
10. **תיקון נגישות המקלדת ב־`IdentityBackupCard.jsx:64-67` (`UX-016`):** החלפת `<label>`+`input hidden` לכפתור `<Button>` עם `ref.current.click()`. *(מאמץ: קטן)*
11. **פתיחת הוראות המטלה כברירת מחדל ב־`WorkspacePage.jsx:172` (`UX-010`):** הוספת `open` ל־`<details>` כדי שתלמידים לא יחמיצו הנחיות מורה. *(מאמץ: קטן)*
12. **הוספת אישור יציאה ב־`AppShell.jsx:42, 53` (`UX-012`):** מונע התנתקות מקרית בלחיצה אחת בנייד. *(מאמץ: קטן)*
13. **שינוי הכפתור `"העתקת נושאי הקורס ל־Claude"` ב־`CoursePage.jsx:72` (`UX-020`):** ניסוח ניטרלי ומקצועי למורים. *(מאמץ: קטן)*
14. **תיקון גריד 4 שדות ב־`InviteStudentForm` (`students.module.css:11`) (`UX-031`):** מתקן פריסה שבורה בקורסים רב־שפתיים. *(מאמץ: קטן)*
15. **קיבוע עמודת שם התלמיד ב־`ProgressPanel` (`assignments.module.css:56`) ותיקון `TaSyncPanel.jsx:66` (`UX-038`):** משפר דרמטית קריאות טבלת התקדמות ורשימת סנכרון TeacherApp. *(מאמץ: קטן)*
16. **הוספת מתג "הצג/הסתר סיסמה" ב־`TextField` (`UX-037`) ו־`useId()` ב־`MathPanel.jsx:122` (`UX-036`):** מקל מיידית על כניסת תלמידים צעירים בנייד ומונע באג רדיו. *(מאמץ: קטן)*

---

## פרק יב — שינויים מערכתיים

1. **מעבר לתבנית Stale-While-Revalidate ב־`useAsync.js`:** במקום להחזיר `status: 'loading'` בכל רענון ולמחוק מסכים, להפריד בין `isInitialLoading` (`status === 'loading' && data === null`) לבין `isRefreshing` (`boolean`). פתרון רוחבי אחד שמבטל הבהובים, איבוד גלילה ואיבוד מצב ב־`AssignmentPage`, `LessonsPage`, `LessonDetailPage`, `ClassBoard`, `StudentsPage` ו־`CoursesPage`.
2. **ארגון מחדש של ניווט המורה במחשב ובנייד:** קיצור סרגל הטאבים בנייד ל־4–5 יעדי ליבה (למשל: בית, מטלות, בדיקות, כיתות + "עוד") והחזרת זהות המשתמש לתפריט פרופיל מסודר הכולל יציאה מוגנת.
3. **איחוד ניהול הכיתות, רשימות התלמידים ו־TeacherApp:** הפיכת `/teacher/classes` למוקד ניהול הכיתות המלא, הפרדת `RosterPanel` מתוך `JoinLinkPanel`, והוספת שיוך מטלות לפי כיתה ב־`AssignmentPage`.
4. **אכיפת מערכת עיצוב אחידה (Design System Hygiene):** איחוד כל הודעות ההצלחה ל־`ToastHost`, החלפת `<select>`/`<textarea>`/`badge`/אקורדיונים מותאמים ברכיבי הליבה (`Select`, `CodeEditor`, `Badge`, `Collapsible`), העלאת ניגודיות גבולות שדות (`--border-control ≥ 3:1`), ואכיפת יעד לחיצה מינימלי של `44×44px` בנייד.
5. **שכבת בטיחות לפעולות הרסניות ושינויים שלא נשמרו:** מדיניות אחידה שכל מחיקה/הסרה/איפוס התקדמות מחייבת `ConfirmDialog` (שחוסם Escape בזמן `busy`), וכל טופס ארוך (`QuestionEditorPage`, `DetailsPanel`) מוגן ב־`useBlocker`.
6. **סטנדרט חיפוש, סינון ובחירה מרובה ברשימות ניהול:** רכיב `ListToolbar` אחיד (חיפוש, סינון לפי קורס/סטטוס, מיון) עבור `StudentsPage`, `AssignmentsPage`, `LessonsPage` ו־`ReviewQueuePage`, בתוספת דפדוף ב־`QuestionBankPage`.
7. **סטנדרט נגישות לחלוניות, פופאוברים ובקרות בחירה:** ניהול פוקוס מלא ב־`NotificationPanel`, השלמת `aria-labelledby`/`aria-describedby` ב־`ConfirmDialog`, תמיכת מקלדת מלאה ב־`VerdictPicker`, ונגישות שגיאות ב־`TextArea`/`Select`.

---

## פרק יג — תוכנית עבודה מדורגת

| שלב | מטרה | ממצאים נפתרים | תלויות | קריטריון הצלחה |
| :--- | :--- | :--- | :--- | :--- |
| **P0 — דחוף** | עצירת איבוד נתונים, חסימות ניווט בנייד וכשלים קריטיים | `UX-001`, `UX-002`, `UX-003`, `UX-004`, `UX-008`, `UX-012`, `UX-013`, `UX-014` | שדרוג `useAsync` תחילה (`UX-002/003/004`) לפני תיקוני הדפים | 0 איבודי קבצים ב־`UploadPanel`; 0 קפיצות עמוד בסימון תלמידים; ניווט מורה בנייד 320px ללא חפיפה; 0 איבוד תשובות בהגשה. |
| **P1 — חשוב** | תיקון ארכיטקטורת מידע, יעילות מורה, כלי תלמיד ונגישות בסיסית | `UX-005`, `UX-006`, `UX-009`, `UX-011`, `UX-015`, `UX-016`, `UX-017`, `UX-018`, `UX-019`, `UX-027`, `UX-028`, `UX-030` | מוקד כיתות (`UX-005`) מקדים שיוך מטלה לפי כיתה (`UX-027`) | יצירת כיתה + העלאת Roster תוך ≤3 קליקים מ־"כיתות"; שיוך כיתה למטלה בקליק 1; 0 כשלי WCAG Level A וניגודיות גבולות ≥3:1. |
| **P2 — שיפור איכות** | האחדת רכיבים, טאבלט/מחשב, בהירות ותחושת מוצר מגובש | `UX-007`, `UX-010`, `UX-020`, `UX-021`, `UX-022`, `UX-023`, `UX-025`, `UX-026`, `UX-029`, `UX-032`, `UX-034`, `UX-035`, `UX-036`, `UX-037`, `UX-038` | אין תלויות חוסמות; רצוי לאחר ייצוב Design System | 0 הבהובי "ריק כוזב"; 0 חפיפות Toast ב־768px; אחידות רכיבי `Select`/`Badge`/`Collapsible`/`Toast` בכל הדפים. |
| **P3 — ליטוש** | עקביות שפה, פריסה משנית ומיקרו־אינטראקציות | `UX-024`, `UX-031`, `UX-033`, הסרת `ListMotif.jsx` מת, הוספת Skeletons | לאחר סיום P1–P2 | כל הכפתורים מציגים ספינר ב־`loading`; 0 מחרוזות קשיחות ב־JSX; מינוח עקבי מלא. |

---

## פרק יד — בדיקות קבלה

1. **ניווט מורה בנייד (`UX-001`):** ברוחבים `320px`, `375px` ו־`390px`, סרגל הטאבים התחתון מציג לכל היותר 5 פריטים בשורה אחת ללא שבירת מילים וללא גלילה אופקית; לחיצה על "עוד" פותחת תפריט נגיש עם שאר מסכי המורה ונסגרת ב־Escape.
2. **שמירת שיעורונים מרובים (`UX-002`):** מורה מעלה 3 קובצי שיעורון ב־`LessonsPage` ולוחץ "שמור טיוטה" על הראשון — 2 השיעורונים הנותרים נשארים גלויים בתור `UploadPanel` ללא מחיקה, והשיעורון הראשון נוסף לרשימה למטה.
3. **שיוך תלמידים למטלה (`UX-003`, `UX-027`):** מורה מסמן 10 תלמידים ב־`StudentsPanel` (או בוחר כיתה שלמה) — הפאנל אינו נעלם, מיקום הגלילה אינו קופץ, והבחירה נשמרת.
4. **תגובות בלוח הכיתה (`UX-004`):** מורה או תלמיד פותחים תגובות בפוסט ומוסיפים תגובה — הלוח אינו מתאפס לספינר, חלונית התגובות נשארת פתוחה והתגובה החדשה מופיעה מיד.
5. **שמירה והגשת מטלה לתלמיד (`UX-008`, `UX-011`):** תלמיד מקליד תשובה בשאלה 1, עובר מיד לשאלה 2, עונה ולוחץ "הגשת מטלה" — שתי התשובות העדכניות נשמרות לפני `submitAnswer` ומוגשות במלואן; אם שאלה 3 ריקה, `submitBox` מציג קישור ישיר לשאלה 3.
6. **הגנת יציאה ושינויים שלא נשמרו (`UX-012`, `UX-014`):** לחיצה על כפתור היציאה פותחת `ConfirmDialog` לפני ניתוק; עריכת שדה ב־`QuestionEditorPage` ולחיצה על "מאגר שאלות" מציגה אזהרה לפני עזיבה.
7. **נגישות מקלדת ו־WCAG (`UX-015`, `UX-016`, `UX-017`, `UX-019`):** ניתן להגיע ב־Tab ולהפעיל את כפתור השחזור ב־`IdentityBackupCard`; קיים `<main>` אחד בלבד ב־`WorkspacePage`; יחס הניגודיות של גבולות שדות הקלט הוא `≥ 3.0:1`; כל מטרת לחיצה בנייד היא `≥ 44×44px` (או לפחות `≥ 24×24px` בבקרות דחוסות).
8. **הודעות Toast ושגיאה (`UX-018`, `UX-023`):** הפעלת `showToast('שגיאה', { kind: 'error' })` ברוחב `768px` מציגה אייקון שגיאה (`AlertCircle`), ממוקמת מעל סרגל הטאבים התחתון ללא חפיפה, ומוכרזת כ־`role="alert"`.
9. **גישה לרשימת ייבואים (`UX-006`) ו־Roster (`UX-005`):** מורה מגיע ל־`/teacher/questions/import` בקליק אחד מתוך `QuestionBankPage`, ולרשימת התלמידים של כיתה (`RosterPanel`) ישירות מכרטיס הכיתה בלי לפתוח "קישור הצטרפות".

---

## פרק טו — עשר ההמלצות החשובות ביותר

*(מדורגות לפי יחס השפעה למאמץ, לפי מבנה 7 הנקודות הנדרש.)*

### 1. תיקון `useAsync` לתבנית Stale-While-Revalidate + השארת פאנלים מרונדרים ברענון (`UX-002`, `UX-003`, `UX-004`)
1. **המצב הקיים:** `useAsync.js:14` משנה `status` ל־`'loading'` בכל `reload()`, ודפים רבים מתנים רינדור ב־`status === 'ready'` או מחזירים `<LoadingState />`.
2. **הבעיה:** כל רענון נתונים מנתק רכיבים פעילים — מוחק את תור העלאת השיעורונים ב־`LessonsPage`, מקפיץ את `AssignmentPage` בכל סימון תלמיד, ומקפל תגובות ב־`ClassBoard`.
3. **היכן מופיעה:** `src/lib/useAsync.js`, `LessonsPage.jsx:25-29`, `AssignmentPage.jsx:60, 184-190`, `ClassBoard.jsx:197`, `LessonDetailPage.jsx:30`, `StudentsPage.jsx:53`.
4. **מדוע בעייתית:** גורמת לאובדן עבודה ממשי (תור העלאה) ולתחושת ממשק איטי, קופצני ושביר.
5. **מה בדיוק צריך לשנות:** להוסיף ל־`useAsync` שדה `refreshing: boolean` ולשמור `status: 'ready'` כאשר `s.data !== null`; להוציא את `UploadPanel` מתנאי `loading` ב־`LessonsPage`.
6. **המצב הרצוי:** רענונים מתבצעים ברקע ללא מחיקת המסך, ללא קפיצת גלילה וללא איפוס תור העלאה או תגובות פתוחות.
7. **איך נבדוק:** שמירת שיעורון 1 מתוך 3 ב־`UploadPanel`, סימון 5 תלמידים ב־`StudentsPanel`, והוספת תגובה ב־`ClassBoard` — בלי שהרכיב ייעלם או יקפוץ.

### 2. תיקון סרגל הניווט התחתון של המורה בנייד (`UX-001`, `UX-021`)
1. **המצב הקיים:** `TeacherLayout.jsx:6-15` מעביר 8 פריטים ל־`AppShell.jsx:65-75`, שמרנדר את כולם ב־`.tabbar` (`flex: 1`), ומסתיר את כרטיס המשתמש בנייד.
2. **הבעיה:** ברוחב 320–390px כל טאב צר מ־48px, התוויות בעברית נשברות ומתנגשות, ואין חיווי מי מחובר.
3. **היכן מופיעה:** `src/layouts/TeacherLayout.jsx`, `src/layouts/AppShell.jsx`, `src/layouts/AppShell.module.css:60-101`.
4. **מדוע בעייתית:** חוסמת שימוש סביר למורה מהטלפון ומייצרת לחיצות שגויות מתמדות.
5. **מה בדיוק צריך לשנות:** להגביל את `.tabbar` ל־4 יעדים ראשיים (`לוח בקרה`, `מטלות`, `בדיקות`, `כיתות`) + טאב 5 `"עוד"` הפותח גיליון/מגירה לשאר המסכים + כרטיס פרופיל וכפתור יציאה.
6. **המצב הרצוי:** 5 טאבים מרווחים (`>= 64px` רוחב, `>= 48px` גובה) עם גישה נקייה לשאר הפיצ'רים וזיהוי ברור של המשתמש המחובר.
7. **איך נבדוק:** בדיקת רוחבי 320px, 375px ו־430px — אפס שבירת שורות, אפס גלילה אופקית, ופתיחה/סגירה תקינה של תפריט "עוד" גם במקלדת.

### 3. אבטחת השמירה האוטומטית בהגשת מטלה והכוונת תלמיד לשאלות חסרות (`UX-008`, `UX-011`)
1. **המצב הקיים:** `WorkspacePage.jsx:209` מנתק `AnswerEditor` במעבר שאלה ומאפס את `flushRefs`; כפתור ההגשה המושבת מציג רק מונה.
2. **הבעיה:** כשל רשת רגעי במעבר שאלה משאיר תשובה לא שמורה שלא תישלח בהגשה; ותלמיד לא יודע איזו שאלה חוסמת אותו.
3. **היכן מופיעה:** `src/features/workspace/WorkspacePage.jsx:109-149, 247-265, 298-301`.
4. **מדוע בעייתית:** פגיעה באמון התלמיד במערכת — איבוד תשובה או חסימה מתסכלת לפני הגשה.
5. **מה בדיוק צריך לשנות:** לפני `submitAnswer(aqId)`, לבדוק אם `answers[aqId].content !== answers[aqId].serverContent` ולקרוא ישירות ל־`saveAnswer` עם טיפול שגיאה; וב־`submitBox` להציג צ'יפים לחיצים של מספרי השאלות שטרם נענו.
6. **המצב הרצוי:** 100% מהתשובות העדכניות מסונכרנות לשרת לפני ההגשה, ותלמיד שחסרה לו שאלה לוחץ עליה ישירות מתוך תיבת ההגשה.
7. **איך נבדוק:** סימולציית ניתוק רשת בשאלה 1, מעבר לשאלה 2, חזרת רשת והגשה — בדיקה ששאלה 1 הוגשה עם התוכן העדכני; ובדיקת ניווט ישיר לשאלה ריקה מתוך `submitBox`.

### 4. איחוד ניהול כיתות, הפרדת `RosterPanel` ושיוך מטלה לפי כיתה (`UX-005`, `UX-027`)
1. **המצב הקיים:** `/teacher/classes` הוא רשימה לקריאה בלבד; יצירת כיתה נמצאת באקורדיון סגור בקורס; `RosterPanel` קבור בתוך `JoinLinkPanel`; וב־`AssignmentPage` מסמנים תלמידים אחד־אחד.
2. **הבעיה:** פיצול מבלבל ומייגע של זרימת העבודה השכיחה ביותר של מורה.
3. **היכן מופיעה:** `TeacherClassesPage.jsx`, `ClassesPanel.jsx`, `JoinLinkPanel.jsx:77`, `AssignmentPage.jsx:410-452`.
4. **מדוע בעייתית:** מאריך משימות שגרתיות מ־2 קליקים ל־7–35 קליקים וגורם למורים לא למצוא את ניהול רשימת הכיתה.
5. **מה בדיוק צריך לשנות:** לאפשר יצירה וניהול מלא של כיתות מתוך `/teacher/classes`, להפריד את `RosterPanel` כסעיף עצמאי בכרטיס הכיתה, ולהוסיף ב־`StudentsPanel` כפתורי בחירה לפי כיתה ו"בחר הכל".
6. **המצב הרצוי:** מורה יוצר כיתה, מעלה אקסל תלמידים ומשייך מטלה לכיתה שלמה במינימום קליקים ובמקום הצפוי.
7. **איך נבדוק:** תרחיש קצה־לקצה: יצירת כיתה והעלאת CSV מתוך `/teacher/classes` (≤3 קליקים), ושיוך כיתה של 30 תלמידים למטלה בלחיצה אחת.

### 5. הוספת אישורי מחיקה והגנת שינויים שלא נשמרו (`UX-012`, `UX-013`, `UX-014`)
1. **המצב הקיים:** יציאה מהמערכת, מחיקת וריאנט, הסרת תלמידים, מחיקת תגובה ושחזור גרסת שיעורון רצים ללא אישור; עזיבת `QuestionEditorPage` דרך תפריט הניווט מוחקת שינויים בשקט.
2. **הבעיה:** טעות לחיצה אחת גורמת לאובדן תוכן או לאיפוס התקדמות תלמידים.
3. **היכן מופיעה:** `AppShell.jsx`, `VariantsPanel.jsx:191`, `ClassesPanel.jsx:65`, `EnrollmentPanel.jsx:103`, `RosterPanel.jsx:90`, `ClassBoard.jsx:88`, `LessonDetailPage.jsx:59-93`, `QuestionEditorPage.jsx:105-110`.
4. **מדוע בעייתית:** פוגעת בתחושת הביטחון של מורים שאינם טכנולוגיים.
5. **מה בדיוק צריך לשנות:** חיבור `ConfirmDialog` לכל פעולה הרסנית וליציאה, והוספת `useBlocker` ב־`QuestionEditorPage` כש־`dirty === true`.
6. **המצב הרצוי:** אף פעולה הרסנית או עזיבת עורך אינה מתבצעת בלי אישור מפורש וברור.
7. **איך נבדוק:** בדיקת הופעת `ConfirmDialog` בכל אחת מהפעולות ואי־אובדן טקסט בעזיבה מבוטלת של עורך השאלה.

### 6. הנגשת `ImportsListPage` ואיזון כפתורי הכותרת במאגר השאלות (`UX-006`, `UX-025`)
1. **המצב הקיים:** `QuestionBankPage.jsx:112-115` מציג שני כפתורי Primary זהים, וכפתור הייבוא מדלג על `/teacher/questions/import` ישירות ל־`/import/new`.
2. **הבעיה:** רשימת הייבואים הפעילים "בלתי נראית" למורה, וההיררכיה בראש המאגר שגויה.
3. **היכן מופיעה:** `src/features/questions/QuestionBankPage.jsx:110-117`.
4. **מדוע בעייתית:** מורים מאבדים גישה לייבואי PDF בתהליך בדיקה.
5. **מה בדיוק צריך לשנות:** לשנות את קישור הכפתור ל־`/teacher/questions/import` ולעצבו כ־`secondary` (תוך השארת "שאלה חדשה" כ־`primary`).
6. **המצב הרצוי:** קליק אחד מוביל לניהול כל הייבואים (וממנו ל"ייבוא חדש"), והיררכיית הפעולות בכותרת ברורה.
7. **איך נבדוק:** לחיצה ממאגר השאלות פותחת את `ImportsListPage` ומציגה ייבואים ממתינים לצד כפתור "ייבוא חדש".

### 7. שדרוג לוח הבקרה של המורה והוספת חיפוש/סינון ברשימות (`UX-028`, `UX-030`)
1. **המצב הקיים:** `TeacherHomePage` מציג רק מוני תלמידים/קורסים/שאלות; וב־`StudentsPage`, `AssignmentsPage`, `LessonsPage` ו־`ReviewQueuePage` אין חיפוש או סינון.
2. **הבעיה:** ככל שהמורה צובר נתונים, איתור תלמיד, מטלה או הגשה הופך לגלילה אינסופית.
3. **היכן מופיעה:** `TeacherHomePage.jsx`, `StudentsPage.jsx`, `AssignmentsPage.jsx`, `LessonsPage.jsx`, `ReviewQueuePage.jsx`.
4. **מדוע בעייתית:** פוגעת במהירות וביעילות היומיומית — הצורך המרכזי של מורים.
5. **מה בדיוק צריך לשנות:** להוסיף ב־`TeacherHomePage` כרטיס "בדיקות ממתינות" (נתוני `fetchReviewQueue`) וכרטיס מטלות פעילות; ולהוסיף שדה חיפוש + מסנן סטטוס/קורס בראש 4 דפי הרשימות.
6. **המצב הרצוי:** המורה רואה בכניסה מיד מה דורש טיפול, ומאתר כל תלמיד/מטלה תוך שניות.
7. **איך נבדוק:** הזנת מחרוזת חיפוש ובחירת מסנן בכל אחד מ־4 המסכים ואימות סינון מיידי ללא שגיאות.

### 8. הוספת כלי מענה חיוניים לתלמיד: נוסחאות מתמטיות ואיפוס קוד התחלתי (`UX-009`, `UX-010`)
1. **המצב הקיים:** תלמיד מקבל `<textarea>` עירום בשאלות טקסט/מעקב, ואין דרך לשחזר קוד התחלתי בשאלות קוד; הוראות המטלה סגורות.
2. **הבעיה:** פער כלי כתיבה מול המורה ותקיעות של תלמידים צעירים.
3. **היכן מופיעה:** `src/features/workspace/WorkspacePage.jsx:171-176, 324-330`.
4. **מדוע בעייתית:** פוגעת ישירות באיכות חוויית הלמידה ובמסוגלות העצמית של התלמיד.
5. **מה בדיוק צריך לשנות:** להוסיף כפתור "איפוס לקוד התחלתי" (עם `ConfirmDialog`) כש־`starter_code` קיים והתשובה שונתה; לפתוח `instructions` כברירת מחדל; ולהציע עורך נוסחאות (`MathPanel` / `MarkdownField` מפושט) בשאלות טקסט.
6. **המצב הרצוי:** תלמיד יכול להקליד נוסחאות בקלות, לשחזר קוד התחלתי בביטחון ולקרוא את ההנחיות מיד בכניסה.
7. **איך נבדוק:** עריכת קוד ואיפוסו חזרה ל־`starter_code` לאחר אישור; הזנת נוסחה בשאלת טקסט וצפייה בה מוצגת כראוי במסך הבדיקה של המורה.

### 9. תיקון מטרות לחיצה, ניגודיות גבולות וכשלי WCAG 2.2 AA (`UX-015`, `UX-016`, `UX-017`, `UX-019`, `UX-035`, `UX-036`)
1. **המצב הקיים:** גבולות שדות ב־1.26:1, מטרות לחיצה של 20–34px, `input hidden` לא נגיש ב־`IdentityBackupCard`, `<main>` מקונן, `VerdictPicker` ללא חיצים ו־`NotificationPanel` ללא ניהול פוקוס.
2. **הבעיה:** אי־עמידה בתקן WCAG 2.2 AA ופגיעה בשימושיות מגע ומקלדת.
3. **היכן מופיעה:** `tokens.css:9`, `content.module.css:56`, `Badge.module.css:3`, `UploadPanel.jsx:96`, `IdentityBackupCard.jsx:66`, `WorkspacePage.jsx:201`, `VerdictPicker.jsx:15`, `NotificationPanel.jsx:16`.
4. **מדוע בעייתית:** חוסמת משתמשים עם מוגבלויות ומקשה על כל משתמשי המובייל.
5. **מה בדיוק צריך לשנות:** כהה את `--border-control` ל־≥3:1, להגדיל יעדי לחיצה ל־44px בנייד, להחליף `input hidden` בכפתור, להסיר `<main>` מקונן, להוסיף Skip Link וניהול פוקוס ב־`NotificationPanel` וחיצים ב־`VerdictPicker`.
6. **המצב הרצוי:** מעבר חלק של ניווט מקלדת מלא, ניגודיות ברורה של כל שדה וכפתור, ולחיצה נוחה באגודל.
7. **איך נבדוק:** בדיקת Tab/Arrow/Escape מלאה ללא עכבר בכל המסכים, אימות יחס ניגודיות `≥3:1`, ומדידת bounding box של כפתורים בנייד (`≥44px`).

### 10. תיקון `Toast` (אייקון שגיאה ו־Breakpoint), `Button` ספינר וניקוי אי־עקביות UI (`UX-018`, `UX-020`, `UX-023`, `UX-026`, `UX-032`, `UX-033`)
1. **המצב הקיים:** אייקון "וי" בהודעת שגיאה, חפיפת Toast ב־768px, כפתור "רענן" ענק ב־`ProgressPanel`, כפתור `Claude` בכותרת קורס, תצוגה מקדימה כפולה ב־`FeedbackForm`, וכפתור ללא ספינר בטעינה.
2. **הבעיה:** אוסף ליקויים קטנים ובולטים שפוגעים באמינות ובמראה המקצועי של המוצר.
3. **היכן מופיעה:** `Toast.jsx:35`, `Toast.module.css:3`, `assignments.module.css:11,103`, `CoursePage.jsx:72`, `FeedbackForm.jsx:127`, `Button.jsx:18`.
4. **מדוע בעייתית:** אלו הליקויים הראשונים שמשתמשים שמים לב אליהם — ויחס התועלת־למאמץ של תיקונם הוא הגבוה ביותר במערכת.
5. **מה בדיוק צריך לשנות:** יישום חבילת התיקונים המהירים ב־6 הקבצים הללו ביום פיתוח אחד.
6. **המצב הרצוי:** משוב שגיאה/הצלחה וטעינה מדויק, פריסה נקייה ללא התנגשויות CSS, וממשק נקי משרידי פיתוח.
7. **איך נבדוק:** הרצת סבב בדיקות ויזואליות ופונקציונליות ממוקדות על 6 הרכיבים ברוחבי 375px, 768px ו־1440px.
