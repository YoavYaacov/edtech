# Data operations (not schema migrations)

One-off data changes on live data. Each needs its own explicit approval from Yoav and a backup before it runs. They are not recorded in `private.applied_migrations`, which is for schema migrations only.

| Date | File | What | Approval | Ran | Undo |
|---|---|---|---|---|---|
| 13.12.2026 | `20261213_final_answer_fill.sql` | Copies the last-line "**תשובה סופית:**" (or "**תשובה סופית (לפי מפתח התשובות במקור):**") of `question_solutions.explanation_md` into the new `final_answer_md`, for the 792 math questions that have exactly one such line. `explanation_md` is not changed. Guarded: runs only if the set to fill matches the checked list (792 rows, digest `e4cfd688…`), else rolls back. The `set_updated_at` trigger bumps `updated_at` on those rows. | Yoav, 13.12.2026 ("מאשר למלא") | YES, 13.12.2026 ~21:55 Asia/Jerusalem. After: 792 filled, fill digest matches, all 993 explanations identical to the backup | `20261213_final_answer_fill_UNDO.sql`: resets only rows whose value still equals the line in the explanation |

Backup of all 993 `question_solutions` rows (id, final_answer_md, md5 of explanation_md, updated_at) taken before the run: `/mnt/project-files/backups/final-answer-fill-2026-12-13/`.
