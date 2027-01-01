import { DEMO_PART_IMAGE, DEMO_PART_SOLUTION_IMAGE } from './demoImages';
// Made-up bank questions for demo mode (course c1, topics from demoData.js), so the question picker has something to
// show: every unit, a few sub-topics and all five difficulty levels. Nothing here is real.
const NOW = new Date().toISOString();
const Q = (n, title, body_md, difficulty, topic) => ({
  id: `dq${n}`, course_id: 'c1', title, body_md, difficulty, status: 'ready', question_type: 'text', source_type: 'original', source_year: null,
  updated_at: NOW, question_topics: [{ topic_id: topic }], question_hints: [], question_solutions: null, question_teacher_notes: null,
  tags: [], starter_code: '', programming_language: null, is_language_neutral: false, source_exam: '', question_variants: [],
});
export const DEMO_QUESTIONS = [
  Q(1, 'פתרון משוואה ריבועית', 'פתרו: $x^2 - 5x + 6 = 0$', 'basic', 'p1t1'),
  Q(2, 'איבר כללי בסדרה חשבונית', 'מצאו את האיבר הכללי של הסדרה $3, 7, 11, \\dots$', 'basic', 'p1t3'),
  Q(3, 'משפט פיתגורס', 'במשולש ישר זווית הניצבים הם $6$ ו־$8$. חשבו את היתר.', 'basic', 'p2t1'),
  Q(4, 'הסתברות בהטלת קובייה', 'מטילים קובייה הוגנת פעמיים. מה ההסתברות שסכום התוצאות הוא $7$?', 'basic', 'p3t1'),
  Q(5, 'סכום סדרה הנדסית', 'בסדרה הנדסית $a_1 = 2$ ו־$q = 3$. חשבו את סכום 6 האיברים הראשונים.', 'intermediate', 'p1t4'),
  Q(6, 'אי־שוויון ריבועי', 'פתרו: $x^2 - 4x - 5 < 0$', 'intermediate', 'p1t2'),
  Q(7, 'דמיון משולשים', 'במשולש $ABC$ הקטע $DE$ מקביל ל־$BC$. נתון $AD = 4$, $DB = 6$, $DE = 5$. חשבו את $BC$.', 'intermediate', 'p2t2'),
  Q(8, 'נגזרת של מנה', 'גזרו: $f(x) = \\dfrac{x^2+1}{x-2}$', 'intermediate', 'p4t1'),
  Q(9, 'הסתברות מותנית', 'בכיתה 60% בנות. 30% מהבנות ו־20% מהבנים לומדים 5 יח״ל. בוחרים תלמיד שלומד 5 יח״ל. מה ההסתברות שזו בת?', 'advanced', 'p3t2'),
  Q(10, 'מעגל ומשיק', 'מנקודה $P$ מחוץ למעגל שרדיוסו $5$ יוצא משיק שאורכו $12$. חשבו את המרחק מ־$P$ למרכז המעגל.', 'advanced', 'p2t3'),
  Q(11, 'חקירת פונקציה', 'חקרו את $f(x) = x^3 - 3x^2$: תחום, נקודות קיצון ותחומי עלייה וירידה.', 'advanced', 'p4t2'),
  Q(12, 'שטח בין גרפים — בגרות', 'חשבו את השטח הכלוא בין $y = x^2$ לבין $y = 2x$.', 'bagrut', 'p4t3'),
  { ...Q(13, 'סדרות — שאלת בגרות', 'בסדרה חשבונית סכום 10 האיברים הראשונים הוא $155$ והאיבר העשירי הוא $29$. מצאו את $a_1$ ואת $d$.', 'bagrut', 'p1t3'),
    question_hints: [{ level: 1, content_md: 'כתבו את נוסחת הסכום $S_n = \\frac{n(a_1 + a_n)}{2}$.' },
      { level: 2, content_md: 'מהסכום ומ־$a_{10}$ מקבלים את $a_1$.' }, { level: 3, content_md: 'אחרי שיש $a_1$, השתמשו ב־$a_{10} = a_1 + 9d$.' }] },  // written as parts in its text but without real parts yet, to show the "split into parts" offer
  { ...Q(14, 'הסתברות — כד עם כדורים', 'בכד יש פי $5$ כדורים כחולים מאדומים. מוציאים כדור, ואם הוא כחול משאירים אותו בחוץ.\n\n**א.** כמה כדורים מכל צבע יש בכד, אם ידוע ש־$P(\\text{שונים}) = \\frac{175}{612}$?\n\n**ב.** ידוע שהכדור השני כחול. מה ההסתברות שהראשון היה אדום?\n\n**ג.** חוזרים על התהליך $5$ פעמים. מה ההסתברות שברוב הפעמים הראשון אדום?', 'bagrut', 'p1t1'),
    question_hints: [{ level: 1, content_md: 'סמנו ב־$r$ את מספר האדומים.' }, { level: 2, content_md: 'סעיף ב: נוסחת בייס.' }, { level: 3, content_md: 'ב ו־ג: השתמשו בתשובת סעיף ב.' }],
    question_solutions: { final_answer_md: '**א.** $15$ כחולים ו־$3$ אדומים  **ב.** $\\frac{17}{101}$  **ג.** $0.036$',
      explanation_md: 'נסמן $r$ אדומים ו־$5r$ כחולים.\n\n**א.** משוואה אחת ב־$r$ נותנת $r = 3$.\n\n**ב.** לפי בייס, $\\frac{17}{101}$.\n\n**ג.** בינומי עם $p = \\frac{17}{101}$.\n\n**תשובה סופית (לפי מפתח התשובות במקור):** **א.** 15, 3 **ב.** 17/101 **ג.** 0.036', solution_code: '' } },
  { ...Q(15, 'גאומטריה אנליטית · פרבולה ומשיק · שאלת בגרות לדוגמה', 'נתונה הפרבולה $y^2 = 8x$. מנקודה $A(-2, 3)$ העבירו שני משיקים לפרבולה.\n\n**א.** מצאו את נקודות ההשקה.\n\n**ב.** חשבו את שטח המשולש שקודקודיו $A$ ושתי נקודות ההשקה.', 'bagrut_exam', 'p2t3'),
    source_type: 'bagrut', source_year: 2026, source_exam: 'שאלון לדוגמה (הדמיה)' },
  // two made-up programming questions (course c2), so the live lesson's question panel has something beside the code
  { ...Q(16, 'סכום איברי מערך', 'כתבו פעולה `sum` שמקבלת מערך של מספרים שלמים ומחזירה את סכום האיברים.\n\n**א.** כתבו את הפעולה.\n\n**ב.** הוסיפו ל־`main` קריאה לפעולה עם המערך `{3, 8, 1, 6}` והדפיסו את התוצאה.', 'basic', null),
    course_id: 'c2', question_type: 'code', programming_language: 'java', question_topics: [] },
  { ...Q(17, 'האיבר הגדול במערך', 'כתבו פעולה `max` שמקבלת מערך לא ריק ומחזירה את האיבר הגדול ביותר בו. מה תחזיר הפעולה עבור `{-4, -9, -2}`?', 'intermediate', null),
    course_id: 'c2', question_type: 'code', programming_language: 'java', question_topics: [] },
];

// the parts of dq11 (M8), in the shape the editor reads them (hints and solution embedded)
const part = (id, position, body_md, points, hints, final_answer_md, explanation_md) => ({
  id, question_id: 'dq11', position, label: '', body_md, points,
  question_part_hints: hints.map((content_md, i) => ({ level: i + 1, content_md })),
  question_part_solutions: { solution_code: '', explanation_md, final_answer_md },
  question_part_images: id === 'dqp2' ? [{ ...DEMO_PART_IMAGE }] : [],
  question_part_solution_images: id === 'dqp2' ? [{ ...DEMO_PART_SOLUTION_IMAGE }] : [],
});
export const DEMO_PARTS = [
  part('dqp1', 0, 'מצאו את תחום ההגדרה של הפונקציה.', 5, ['זו פונקציה פולינומית.'], 'כל $x$ ממשי', 'לפולינום אין הגבלות על $x$.'),
  part('dqp2', 1, 'מצאו את נקודות הקיצון של הפונקציה וקבעו את סוגן.', 10, ['גזרו והשוו את הנגזרת ל-0.', 'בדקו את סימן הנגזרת משני צדי כל נקודה.'],
    'מקסימום ב-$(0, 0)$, מינימום ב-$(2, -4)$', '$f\'(x) = 3x^2 - 6x = 3x(x-2)$, ולכן $x=0$ או $x=2$.'),
  part('dqp3', 2, 'ענו על השאלות הבאות:\n\n**i.** מצאו את תחומי העלייה של הפונקציה.\n\n**ii.** מצאו את תחומי הירידה של הפונקציה.', 10, [], 'עולה ב-$x<0$ וב-$x>2$, יורדת ב-$0<x<2$', ''),
];
