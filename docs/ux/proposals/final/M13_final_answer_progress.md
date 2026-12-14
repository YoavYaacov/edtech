# M13 — תשובה סופית נפרדת, דיווח התקדמות, after_solved

(שם: M7 תפוס ל"תמונות בשאלות", M8–M12 תפוסים; לכן M13.) טיוטה, **לא אושרה להרצה**. דרגה R2. גרסה 20261209000450.

**סדר הרצה (הכרחי):** M5ב → M6א → **M13** → M6ב → M5א-3. שער M5א-3 בודק גם ביומן וגם בפועל שכל האובייקטים קיימים.

## מה נוסף
- `question_solutions.final_answer_md` (בנק; בצד הסודי; מילוי ידני; שאלות קיימות ריקות). הרשאות עמודה מפורשות (`select/insert/update`) — בלעדיהן `save_question` נכשל.
- `assignment_questions.has_final_answer` + טבלת צילום `assignment_question_answers` (נפרדת מהפתרון: אחרת חשיפת פתרון הייתה חושפת גם תשובה).
- `question_reveals.kind = 'answer'` (היסטוריה בלבד).
- `assignments.*_visibility` מקבל `after_solved`; אילוץ: במצב `progress_only` אין `after_question_done/after_part_done` (אין תשובה שנשלחת).
- `assignment_progress` + `report_progress(aq, state)`; מצבים: solved / struggling / gave_up; "לא ניסיתי" = אין שורה (`not_tried` מוחק). אין תשובה ריקה מלאכותית. פעילות מפעילה את נעילת הליבה (`mark_first_activity`). התלמיד רואה את שלו תמיד; מורה לפי `tracking_level` (full/progress).
- `save_question` (מפתח חסר = ערך קיים נשמר), `resolve_question`, `publish_assignment`, `unpublish_assignment` — גופים חיים + תוספות בלבד (נבדקו זהים לחי לפני התוספת).
- `private.assignment_open_for_work` הועבר מ-M6ב ל-M13.

## ב-M6ב (עודכן)
`reveal_gate(aq, student, kind)` אחד לפתרון ולתשובה; `reveal_answer`, `teacher_reveal_answer`; מדיניות קריאה לתשובה. הרשאה לחשיפה/קריאה נבדקת תמיד לפי **המדיניות והמצב הנוכחיים**; יומן החשיפות נשמר ואינו הרשאה (חריג יחיד: חשיפה שהמורה עשה בעצמו).

## מה בדוק (53 + 51 + 51 + 60 מרוצות)
`docs/db/tests/m13_tests.py`: דיווח (מצבים, הרשאות, legacy, חשיפה למורה לפי מעקב), after_solved (נעילה, פתיחה, מעבר פתרתי→מתקשה/גמרתי→לא ניסיתי, חזרה, חשיפה חוזרת, אי-תלות בין עזרים), שינוי מדיניות אחרי חשיפה, חלון זמן, בקשות ישירות (insert/update/select), הגשה, legacy, אילוצים, save/publish/unpublish. כולל בדיקת מוטציה: הסרת תנאי `solved` נתפסת.
## עדיין לא נבדק / לא בוצע
- הרצה חיה (אין אישור). נדרשת השוואת גופים חיים מחדש ממש לפני ההרצה.
- ללא ממשק: שדה תשובה סופית בעורך, כפתורי חשיפה, דיווח התקדמות — בעבודה (PR נפרד, הדגמה).
- וריאנטי שפה: תשובה סופית לווריאנטים עדיין ריקה (עמודה לא קיימת בהם); יידרש בעתיד.
- שכפול/ייבוא שאלות: נעשים בצד הלקוח דרך `save_question`; יש להעביר שם את `final_answer_md` (בממשק).
