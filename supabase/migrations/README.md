# Migrations (Dashboard-first)

Migrations are run **manually, in order, in the Supabase SQL Editor**. No CLI.
Each file (from `20260923000000` on) checks the ledger table and refuses to run twice,
then records itself. The database is the source of truth:

```sql
select version, name, applied_at from private.applied_migrations order by version;
```

| # | File | Phase | Applied in production |
|---|------|-------|-----------------------|
| 1 | `20260922000100_foundation.sql` | 1 | yes (22.09.2026, manually) |
| 2 | `20260923000000_migration_ledger.sql` | 2 | yes (24.09.2026) |
| 3 | `20260923000100_content.sql` | 2 | yes (24.09.2026) |
| 4 | `20260923000200_questions.sql` | 2 | yes (24.09.2026) |
| 5 | `20260924000100_safe_delete.sql` | 2 (שיפורים) | yes (24.09.2026) |
| 6 | `20260924000200_assignments.sql` | 3 | yes (24.09.2026) |
| 7 | `20260925000100_feedback.sql` | 4 | yes (25.09.2026) |
| 8 | `20260925000200_safe_delete_v2.sql` | 4 | yes (25.09.2026) |
| 9 | `20260925000300_feedback_metadata.sql` | 4 | yes (25.09.2026) |
| 10 | `20260926000100_notifications.sql` | 5 | yes (per project doc) |
| 11 | `20260929000100_ai_runs.sql` | 6 (Round 1A) | yes (29.09.2026, per owner report) |
| 12 | `20260930000100_student_auth_hardening.sql` | Round A | yes (per live ledger, verified 17.11.2026) |
| 13 | `20260930000200_course_languages.sql` | Round C1 | yes (per live ledger, verified 17.11.2026) |
| 14 | `20260930000300_question_variants.sql` | Round C1 | yes (per live ledger, verified 17.11.2026) |
| 15 | `20260930000400_language_resolution.sql` | Round C1 | yes (per live ledger, verified 17.11.2026) |
| 16 | `20261001000100_course_sort_order.sql` | Acceptance fixes | yes (per live ledger, verified 17.11.2026) |
| 17 | `20261002000100_ai_variants_and_clone.sql` | Phase 6 final round (C2 + C3) | yes (per live ledger, verified 17.11.2026) |
| 17b | `20261003000100_question_import_core` | PDF question import | yes (07.10.2026, per live ledger). **The .sql file is NOT in this repo** — add it from the original upload |
| 18 | `20261117000100_classes_and_topic_status.sql` | Student screen (batch 1) | yes (applied by owner, verified in ledger) |
| 19 | `20261117000200_delete_class.sql` | Batch 2: delete class (atomic) | NO - not applied (awaiting approval) |
| 20 | `20261117000300_lessons.sql` | Batch 2: lessons engine | NO - not applied (run after row 19) |
| 21 | `20261118000100_join_links_and_identity.sql` | Batch 4: join links, encrypted ID, join approval | NO - not applied (run after row 20; needs Vault + pgcrypto) |
| 22 | `20261118000200_class_board.sql` | Batch 5: class board + comments | NO - not applied (run after row 21) |
| 23 | `20261118000300_class_roster.sql` | Batch 4b: class roster + join by name and ID | NO - not applied (run after row 22) |
| 24 | `20261118000400_pending_join.sql` | Registration fix: server-side pending join bound to the e-mail | Yes (verified in production 2026-11-18) |
| 25 | `20261119000100_teacherapp_sync.sql` | Batch 7: read-only sync of class rosters from TeacherApp (groups -> classes, preview/approve, change notices); roster rows may exist without an ID | NO - not applied (run after row 24) |
| 26 | `20261119000600_teacherapp_id_sync.sql` | Batch 7: full ID sync from TeacherApp (server-side decrypt with the TeacherApp key and re-encrypt with this system's key; kinds id_fill / id_conflict / id_conflict_claimed) + identity backup package (HMAC-signed, restore by stable ids). Needs row 25 AND TeacherApp migration 0009 + Vault secret `teacherapp_identity_key` | NO - not applied (awaiting approval) |
| 27 | `20261209000100_assignment_kind_and_classes.sql` | M5a-1: additive infrastructure only (10 nullable columns + constraints on `assignments`, SELECT-only grants, kind-class guard trigger, `assignment_classes` + RLS). No write grants on the new columns, no new-model behaviour | YES (09.12.2026 ~01:33 Asia/Jerusalem, one transaction, after one dry run; exact file as run) |
| 28 | `20261209000200_assignment_core_lock.sql` | M5a-2: `assignments.first_activity_at` (SELECT-only), core-settings lock trigger, first-activity marker triggers on `answers` and `question_reveals` (SECURITY DEFINER). Touches live write paths; only marks new-model assignments (`kind` not null), so no effect today | YES (09.12.2026 ~01:39 Asia/Jerusalem, one transaction, after one dry run; exact file as run) |
| 29 | `20261213000100_question_images.sql` | M7: images in questions. Private bucket `question-images` (PNG/JPEG/WebP, 5MB), `question_images` (up to 3 per question, owner reads, writes only via `add/update/remove_question_image`), `assignment_question_images` (copy taken at publish by an AFTER UPDATE OF `snapshot_at` trigger on `assignment_questions`), 4 storage policies. Creates only; changes no existing object or row. FK to `questions` is ON DELETE CASCADE like the other parts of a question (hints, solutions, variants). Rollback: `docs/ux/proposals/final/M7_rollback.sql` | YES (13.12.2026 ~20:20 Asia/Jerusalem, one transaction, after a route-A snapshot; statements as run) |
| 30 | `20261209000300_assign_recipients.sql` | M5b: `public.assign_recipients` (SECURITY DEFINER): assign an assignment to several classes and private students at once, atomically, with ownership, enrollment and language checks; refuses closed assignments. New function only; nothing in the app calls it yet. Rollback: `docs/ux/proposals/final/M5b_rollback.sql` (PR 36) | YES (13.12.2026 ~21:20 Asia/Jerusalem, one transaction, after a route-A snapshot; function body identical to the file) |
| 31 | `20261209000400_submit_assignment.sql` | M6a: `assignment_students.submitted_at` (immutable once set, by trigger), `assignments.allow_late_submission` (default true, read-only for teachers until M5a-3), and `public.submit_assignment` (SECURITY DEFINER) for whole-assignment submission by a recipient. Existing assignments (kind NULL) keep the old flow. Rollback: `docs/ux/proposals/final/M6a_rollback.sql` (PR 36); drops submission times once in use | YES (13.12.2026 ~21:25 Asia/Jerusalem, one transaction, after a route-A snapshot; both function bodies identical to the file) |
| 32 | `20261209000450_final_answer_and_progress.sql` | M13: `question_solutions.final_answer_md` (owner-only), `assignment_questions.has_final_answer`, tables `assignment_question_answers` and `assignment_progress` (RLS), `report_progress`, visibility mode `after_solved`, reveal kind `answer`; `resolve_question`, `save_question`, `publish_assignment`, `unpublish_assignment` replaced with the M13 additions only. Legacy assignments (kind NULL) unchanged. Rollback: `docs/ux/proposals/final/M13_rollback.sql` (PR 36) | YES (13.12.2026 ~21:45 Asia/Jerusalem, one transaction via execute_sql, after a route-A snapshot; all 7 function bodies identical to the file) |
| 33 | `20261209000500_enforce_assignment_settings.sql` | M6b: server-side enforcement for new-model assignments only (`kind` not null): write lock after submission and after the due date when late work is not allowed, `hints_enabled` / `hints_staged`, answer and solution reveal by visibility mode and date (`private.reveal_gate`), reveal history is not read permission. Legacy assignments (kind NULL) keep the live behaviour. Replaces read/reveal policies and functions. Rollback: `docs/ux/proposals/final/M6b_rollback.sql` | YES (14.12.2026 ~08:37 Asia/Jerusalem, one transaction via execute_sql, after a route-A snapshot; file identical to the approved copy) |
| 34 | `20261209000600_assignment_new_model_enable.sql` | M5a-3: column INSERT/UPDATE grants to `authenticated` on the 10 new-model columns of `assignments` + `allow_late_submission`. Gate refuses to run without M6a, M13 and M6b (ledger and objects). Opens the new-model create screen for teachers. Rollback: `docs/ux/proposals/final/M5a3_rollback.sql` | YES (14.12.2026 ~08:40 Asia/Jerusalem, one transaction, after a route-A snapshot; grants verified on all 11 columns) |
| 35 | `20261214000100_class_links.sql` | C1: class page links card. Table `class_links` (RLS, no client grants) and `list/add/update/delete/reorder_class_link(s)` RPCs (owner writes, enrolled students read). New objects only. Rollback: `docs/ux/proposals/final/C1_rollback.sql` | YES (14.12.2026 ~19:50 Asia/Jerusalem, one transaction via execute_sql from the main chat on Yoav's explicit OK, after a backup; verified with `docs/ux/proposals/final/C_verify.sql`) |
| 36 | `20261214000200_class_layout.sql` | C4: `classes.layout` (nullable jsonb, checked card list) and `set_class_layout` for the teacher's card order. Existing rows stay NULL (default order). Rollback: `docs/ux/proposals/final/C4_rollback.sql` | YES (14.12.2026 ~19:50 Asia/Jerusalem, one transaction via execute_sql from the main chat on Yoav's explicit OK, after a backup; verified with `docs/ux/proposals/final/C_verify.sql`) |
| 37 | `20261214000300_class_files.sql` | C2: class page files card. Private bucket `class-files` (20MB), table `class_files`, 3 storage policies, `list/add/rename/remove_class_file` RPCs. New objects only. Rollback: `docs/ux/proposals/final/C2_rollback.sql` | YES (14.12.2026 ~19:50 Asia/Jerusalem, one transaction via execute_sql from the main chat on Yoav's explicit OK, after a backup; verified with `docs/ux/proposals/final/C_verify.sql`) |
| 38 | `20261214000400_class_post_groups.sql` | C3: one post to several classes. `class_posts.group_id` (nullable), `create_class_post_multi`, `update_class_post_group`, `delete_class_post_group`, `post_group_classes`. Existing posts unchanged. Rollback: `docs/ux/proposals/final/C3_rollback.sql` | YES (14.12.2026 ~19:50 Asia/Jerusalem, one transaction via execute_sql from the main chat on Yoav's explicit OK, after a backup; verified with `docs/ux/proposals/final/C_verify.sql`) |
| 39 | `20261214000500_board_notifications.sql` | C5: post notifications. Table `board_notifications` (RLS), `notify_class_post` (opt-in per post), `my_board_notifications`. Separate from the existing `notifications`. Rollback: `docs/ux/proposals/final/C5_rollback.sql` | YES (14.12.2026 ~19:50 Asia/Jerusalem, one transaction via execute_sql from the main chat on Yoav's explicit OK, after a backup; verified with `docs/ux/proposals/final/C_verify.sql`) |
| 40 | `20261215000100_question_parts.sql` | M8: multi-part questions. Tables `question_parts`, `question_part_hints`, `question_part_solutions`, `question_part_images` (RLS); `assignment_questions` gets `parent_id`, `part_label`, `points`; `save_question_parts` and part-image RPCs; publish/submit/reveal understand parts. Rollback: `docs/ux/proposals/final/M8_rollback.sql` | YES (15.12.2026 ~12:42 Asia/Jerusalem, one transaction via execute_sql from the main chat on Yoav's explicit OK, after a backup; verified: ledger once, tables, policies, grants, indexes and function logic match the tested copy; the live function bodies were sent without comments) |
| 41 | `20261215000200_personal_class.sql` | M12: private students (personal class). | YES (15.12.2026; row added later, see the ledger) |
| 42 | `20261215000300_chat.sql` | M11: chat. | YES (15–16.12.2026; row added later, see the ledger) |
| 43 | `20261216000100_question_import_batches.sql` | M14: import of hevanti-questions v1 files. New tables `question_import_batches`, `question_import_items` (RLS, owner only); SECURITY INVOKER RPCs `start_question_import_batch`, `import_question_item` (one question + parts via `save_question`/`save_question_parts`, idempotent per file+ref, always draft), `finish_question_import_batch`, `undo_question_import_batch` (archives only questions not used in assignments, deletes nothing), `restore_question_import_batch`. Tests: `docs/db/tests/m14_tests.py`. Rollback: `docs/ux/proposals/final/M14_rollback.sql` | no (needs Yoav's explicit OK) |
| 44 | `20261222000100_answer_activity.sql` | M15: work-process counters for the AI-use estimate. New table `answer_activity` (RLS: owner teacher reads; no content column) and SECURITY DEFINER RPC `record_answer_activity` (assigned student, published + open assignment, unsubmitted answer, clamped increments). Tests: `docs/db/tests/m15_tests.py`. Rollback: `docs/db/rollback/20261222000100_answer_activity_rollback.sql` | YES (22.12.2026 21:37, Yoav approved in advance) |
| 45 | `20261223000100_class_recipients.sql` | M16: an assignment goes to a class, also to students who join it later. Helper `private.sync_class_recipients`; `publish_assignment` syncs linked-class members and publishes with a linked class even when it is empty; trigger `class_students_join_assignments` gives a new class member the class's published assignments in their language; `assign_recipients` skips other-language class members instead of refusing. Both functions edited in place by anchored text replacement. Rollback: `docs/db/rollback/20261223000100_class_recipients_rollback.sql` (verified to restore the pre-run md5) | YES (23.12.2026 19:43, Yoav approved 19:40) |

Rows 12-15 are applied in Production (per owner report). Row 16 is new. Rows 12-15 must be run in this order, one file per SQL Editor query. Each checks the previous version and refuses to run out of order.
Edge Functions `invite-student` (changed) and `delete-student` (new) must be deployed by hand after row 12-13 (the new invite flow calls
`admin_provision_student` and `admin_find_auth_user`).

After running a migration, update this table and the project doc in the same commit.

Rules:
- Never edit a migration that was already applied. Changes = a new file.
- New foreign keys to `courses`, `topics` or `questions` must be `ON DELETE RESTRICT` (decision 25).
- Run each file as one SQL Editor query (paste the whole file, Run). Files use `begin; … commit;`,
  so a failure changes nothing.
