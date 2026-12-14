// Made-up bank questions for demo mode (course c1, topics from demoData.js), so the question picker has something to
// show: every unit, a few sub-topics and all four difficulty levels. Nothing here is real.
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
  Q(13, 'סדרות — שאלת בגרות', 'בסדרה חשבונית סכום 10 האיברים הראשונים הוא $155$ והאיבר העשירי הוא $29$. מצאו את $a_1$ ואת $d$.', 'bagrut', 'p1t3'),
];
