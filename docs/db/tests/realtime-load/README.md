# Live lesson (M28) — load test against a LOCAL Supabase Realtime

Never points at the live project: a local Postgres (`supabase/postgres`) and a local Realtime server (`supabase/realtime`)
in docker. Each student has its own WebSocket (like a phone); the teacher pushes through the same SQL functions the app
calls, as the authenticated teacher, at the app's pace (`liveSync.spacingFor`), with one small edit per batch.

## Setup (once)
1. `docker run -d --name rtdb -p 54322:5432 -e POSTGRES_PASSWORD=postgres supabase/postgres:15.8.1.085`
2. Replace `auth.uid()` with the live definition (reads `request.jwt.claims` too), create schema `_realtime`.
3. Run `supabase/realtime:v2.34.47` with `SEED_SELF_HOST=true`, `API_JWT_SECRET=<secret>` (also in `RT_SECRET`),
   `DB_*` pointing at rtdb (user `supabase_admin`). Where the host has no IPv6, mount a copy of the release's
   `runtime.exs` with `socket_opts: [:inet]`. Add `127.0.0.1 realtime-dev.localhost` to /etc/hosts.
4. Connect one client once (creates the realtime schema), then add the fixtures (private.applied_migrations row
   20261230000100, private.rt_ping, courses/classes/class_students) and apply `20261231000100_live_lessons.sql`.

## Run
`npm i pg ws` next to these files, then `N=40 DURATION=60000 node load.mjs`.

## Result, 30.12.2026 (result-2026-12-30-40-students.txt)
40 students + 1 late joiner + 1 who drops for ~9 s + 1 outsider, 60 s of typing (117 batches, 7 terminal updates):
- every connected student received every message, in order; delay teacher→student p50 7 ms, p99 10 ms (local, no
  internet in between; through Supabase add the network round trip)
- 81 messages/s for the whole class (free plan: 100/s), 257 bytes per message on average (edits, not whole code)
- the student who dropped and the late joiner have the exact final code after reading the state (as the app does)
- the outsider's join is refused (CHANNEL_ERROR) and its live_state is not_found; a student who tries to send on the
  class channel reaches nobody and only gets its own channel closed for a moment

## Live whiteboard (M29), 31.12.2026 — `board_load.mjs`
Same local setup, plus `20261231000300_live_boards.sql` (the local storage schema needs the columns `public`,
`file_size_limit`, `allowed_mime_types` on `storage.buckets`; the live one has them). Run: `N=40 DURATION=60000 node board_load.mjs`.
The teacher draws for 60 s: wavy strokes streamed while drawn (put + pts), a formula and a rectangle every 12 batches,
erasing, and the teacher's view moving. Every student applies the ops with the app's own `boardModel.applyOps`.
- 40 students, a batch every 513 ms (result-2026-12-31-board-40-students-513ms.txt): every connected student got all
  117 messages in order and ends with exactly the teacher's page; delay p99 9 ms (local); 76 messages/s (limit 100);
  ~495 bytes per message. The student who dropped and the late joiner have the exact page after reading it again.
  The outsider is refused (CHANNEL_ERROR, live_board not_found).
- 40 students, a batch every 1 s (what the app now does for a class of 40, `liveSync.boardIntervalFor`,
  result-2026-12-31-board-40-students-1s.txt): the same checks pass, 39 messages/s, ~715 bytes per message.
- Monthly quota (free plan: 2 million Realtime messages, each student's copy counts): with 40 students a batch every
  second is ~2,460 messages per minute of continuous drawing, about 800 minutes of non-stop drawing a month. Idle
  moments send nothing.
