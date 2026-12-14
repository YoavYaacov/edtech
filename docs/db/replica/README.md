# העתק מקומי של הסכמה (PostgreSQL 16)

נבנה מ־`supabase/migrations/` + stubs. **אינו עותק של נתוני הייצור** ואינו זהה לו לחלוטין.

- הרצה: להפעיל שרת זמני (`initdb` + `pg_ctl -o "-p 5499 -k /tmp/pgdry"`), ואז `PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh`. הפלט הצפוי: `BUILD-OK`.
- `stub.sql` — תחליפים מקומיים בלבד ל־auth, Vault ותפקידים (מפתחות זמניים, ללא סודות אמיתיים).
- `missing_ai_runs_SCHEMA_RESTORE_NOT_ORIGINAL.sql` — שחזור סכמה של מיגרציה שאינה במאגר. אינו המקור. ראו `docs/db/MISSING_MIGRATIONS.md`.
- מיגרציות TeacherApp (`20261119*`) מדולגות.
- בדיקה שעוברת מקומית אינה הוכחה לחי: פערים מתועדים ב־`MISSING_MIGRATIONS.md`.
- `STOP_BEFORE=<גרסה>` בונה רק מיגרציות ישנות מהגרסה הזו. נדרש לבדיקות שמריצות מיגרציה בעצמן אחרי שהיא כבר נשמרה ב־`supabase/migrations/`. למשל בדיקות M7: `STOP_BEFORE=20261213000100`; בדיקות PR 36 (M5ב ואילך): `STOP_BEFORE=20261209000300`.
