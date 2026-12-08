# הצעות migration סופיות (2026-12-07) — כל אחת מאושרת בנפרד

**סטטוס: הצעות בלבד. שום דבר לא הורץ.** נכתבו אחרי קריאת המבנה החי (קריאה בלבד, 2026-12-07) ולפי כל ההחלטות עד 06.12 20:11 ו־07.12. לפני הרצה של כל אחת: הצגת `pg_get_functiondef` החי של כל פונקציה שמשתנה, אישור נפרד, רישום ב־`private.applied_migrations`, קובץ ב־`supabase/migrations/`.

| הצעה | קובץ | נוגע בהתנהגות חיה? | תלות | המלצת סדר |
|---|---|---|---|---|
| M5א — עמודות סוג מטלה + `assignment_classes` | [M5a](M5a_assignment_kind_and_classes.md) | לא (ברירות מחדל משמרות את המצב) | – | 1 |
| M5ב — RPC `assign_recipients` | [M5b](M5b_assign_recipients.md) | לא (פונקציה חדשה) | M5א | 2 |
| M6א — `submitted_at`, `allow_late_submission`, `submit_assignment` | [M6a](M6a_submission.md) | לא (חדש, לא נקרא עד שהקוד מוזג) | M5א | 3 |
| M6ב — נעילה וחשיפת פתרונות לפי מדיניות | [M6b](M6b_lock_and_disclosure.md) | **כן** (3 פונקציות/מדיניות חיות) | M6א + קוד | 4, רק כשהקוד מוכן |
| M7א — תמונות: bucket, טבלאות, RLS | [M7a](M7a_question_images.md) | לא | – | במקביל לכל |
| M7ב — snapshot תמונות בפרסום | [M7b](M7b_publish_snapshot.md) | **כן** (`publish_assignment`) | M7א | אחרי M7א |
| D23/M12 — `classes.kind` + כיתה אישית | [M12](M12_personal_class.md) | **כן** (`my_classes` ורשימות) | אישור D23 | אחרי M5ב |

הערה על נתונים קיימים (נקראו): 25 מטלות, 16 נמענים, 26 תשובות (24 הוגשו), 7 רישומים לקורסים ללא כיתה, 2 כיתות. **אין backfill של נתוני אמת באף הצעה.**
