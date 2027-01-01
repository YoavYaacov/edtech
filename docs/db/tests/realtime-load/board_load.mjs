// Load test of the live whiteboard (M29) against a LOCAL Supabase Realtime + Postgres (docker), never the live project.
// N students (each with its own socket, like N phones) watch while the teacher draws for DURATION ms: strokes sent while
// they are drawn (put + growing pts), shapes, a formula, erasing, and the teacher's view moving. Every student applies the
// ops to its own copy (boardModel.applyOps, the app's code) and must end with exactly the teacher's page.
import { asUser, client, db, sleep } from './common.mjs';
import { applyOps, fromList } from '/home/user/edtech/src/features/live/board/boardModel.js';

const N = Number(process.env.N ?? 40);
const DURATION = Number(process.env.DURATION ?? 60000);
const PUSH_MS = Number(process.env.PUSH_MS ?? Math.max(150, Math.ceil((N + 1) * 1000 / 80))); // liveSync.spacingFor, app interval 150 ms
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const T = id(1), COURSE = id(2), K = id(3), OUT = id(9999);
const S = Array.from({ length: N + 1 }, (_, i) => id(1000 + i)); // S[N] = late joiner
const pgc = db(); await pgc.connect();
await pgc.query('delete from public.live_lessons; delete from public.class_students; delete from public.classes; delete from public.courses; delete from realtime.messages');
await pgc.query("insert into public.courses values ($1, $2, 'math')", [COURSE, T]);
await pgc.query("insert into public.classes (id, owner_id, course_id, title) values ($1, $2, $3, 'k')", [K, T, COURSE]);
for (const s of S) await pgc.query('insert into public.class_students (class_id, course_id, student_id) values ($1, $2, $3)', [K, COURSE, s]);
const created = await asUser(pgc, T, "select public.live_create($1, 'board load', 'java', '', 'live', null, null, 'board')", [K]);
const LESSON = created.lesson_id;
const st0 = await asUser(pgc, T, 'select public.live_state($1)', [LESSON]);
const ITEM = st0.items[0].id;

const sentAt = new Map();
const stats = [];
const read = async (sub) => asUser(pgc, sub, 'select public.live_board($1)', [ITEM]);
function student(sub, label, board) {
  const c = client(sub); c.connect();
  const me = { label, c, status: null, got: 0, lastSeq: 0, outOfOrder: 0, lat: [], latDb: [], bytes: 0, objs: board ? fromList(board.objects) : null, rev: board?.rev ?? 0, reads: 0 };
  const t0 = Date.now();
  const ch = c.channel(`l:${K}`, { config: { private: true } });
  ch.on('broadcast', { event: 'live' }, ({ payload: p }) => {
    const now = Date.now();
    me.got += 1;
    if (p.s <= me.lastSeq) me.outOfOrder += 1;
    if (me.lastSeq && p.s > me.lastSeq + 1) (me.gaps ??= []).push([me.lastSeq, p.s]);
    me.lastSeq = Math.max(me.lastSeq, p.s);
    if (sentAt.has(p.s)) me.lat.push(now - sentAt.get(p.s));
    if (p.ts) me.latDb.push(now - p.ts);
    me.bytes += JSON.stringify(p).length;
    if (p.t === 'board' && me.objs) {
      if (Array.isArray(p.ops) && Number(p.b) === Number(me.rev)) { me.objs = applyOps(me.objs, p.ops); me.rev = p.r; }
      else { me.needsRead = (me.needsRead ?? 0) + 1; me.objs = null; }   // the app reads the page again (live_board)
    }
  });
  ch.subscribe((s) => { me.status = s; (me.hist ??= []).push(`${Date.now() - t0}:${s}`); });
  me.ch = ch;
  stats.push(me);
  return me;
}
const first = await read(S[0]);
const kids = S.slice(0, N).map((s, i) => student(s, `s${i}`, first));
const outsider = student(OUT, 'outsider', null);
await sleep(5000);
console.log(`joined ${kids.filter((k) => k.status === 'SUBSCRIBED').length}/${N}; outsider: ${outsider.status}`);

// the teacher draws: a wavy stroke every ~2.5 s, its points streamed as it is drawn (~40 points/s)
let z = 1;
let pending = [];
let stroke = null;
let t = 0;
let n = 0;
const rpcMs = [];
let pushes = 0;
const start = Date.now();
let dropped = null; let late = null;
const drawn = [];
while (Date.now() - start < DURATION) {
  const el = Date.now() - start;
  // what happened during this batch's time
  const pts = Math.max(1, Math.round(PUSH_MS / 25));
  for (let i = 0; i < pts; i += 1) {
    if (!stroke || stroke.p.length >= 200) {
      if (stroke) drawn.push(stroke.id);
      stroke = { id: `s${n++}`, p: [] };
      const x = 100 + (n % 10) * 90; const y = 100 + Math.floor(n / 10) * 60;
      stroke.x = x; stroke.y = y;
      pending.push({ o: 'put', id: stroke.id, z: z++, v: { k: 's', c: '#2563eb', w: 4, p: [x, y] } });
      stroke.p.push(x, y);
      continue;
    }
    t += 1;
    const x = Math.round((stroke.x + stroke.p.length * 0.8) * 10) / 10; const y = Math.round((stroke.y + Math.sin(t / 4) * 20) * 10) / 10;
    stroke.p.push(x, y);
    const last = pending[pending.length - 1];
    if (last?.id === stroke.id && last.o === 'pts') last.p.push(x, y);
    else if (last?.id === stroke.id && last.o === 'put') last.v.p.push(x, y);
    else pending.push({ o: 'pts', id: stroke.id, p: [x, y] });
  }
  if (pushes % 12 === 5) pending.push({ o: 'put', id: `f${pushes}`, z: z++, v: { k: 'f', c: '#7c3aed', s: 34, x: 50 + pushes, y: 40, tex: "f'(x) = 3x^2 - 6x" } });
  if (pushes % 12 === 6) pending.push({ o: 'put', id: `r${pushes}`, z: z++, v: { k: 'r', c: '#e8590c', w: 4, b: [pushes, 300, 120, 80] } });
  if (pushes % 12 === 9 && drawn.length > 2) pending.push({ o: 'del', id: drawn.shift() });       // erasing
  if (pushes % 8 === 3) pending.push({ o: 'put', id: '_view', z: -1, v: { k: 'view', b: [pushes * 3, 0, 1240, 640] } });
  const ops = pending; pending = [];
  const r0 = Date.now();
  const nextSeq = Number((await pgc.query('select seq from public.live_lessons where id = $1', [LESSON])).rows[0].seq) + 1;
  sentAt.set(nextSeq, r0);
  const res = await asUser(pgc, T, 'select public.live_board_push($1, $2)', [ITEM, JSON.stringify(ops)]);
  rpcMs.push(Date.now() - r0);
  if (!res.ok) throw new Error(`push failed ${JSON.stringify(res)}`);
  pushes += 1;
  if (!dropped && el > DURATION * 0.3) { dropped = kids[N - 1]; dropped.c.disconnect(); console.log(`s${N - 1} drops`); }
  if (dropped && !dropped.back && el > DURATION * 0.45) { dropped.back = true; dropped.c.connect(); console.log(`s${N - 1} back`); }
  if (!late && el > DURATION * 0.6) { late = student(S[N], 'late', await read(S[N])); console.log('late student joins (reads the page first)'); }
  await sleep(Math.max(0, PUSH_MS - (Date.now() - r0)));
}
await sleep(3000);
const teacher = await read(T);
// canonical text (keys sorted: the database stores jsonb with its own key order)
const canon = (x) => (Array.isArray(x) ? `[${x.map(canon).join(',')}]` : x && typeof x === 'object' ? `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canon(x[k])}`).join(',')}}` : JSON.stringify(x));
const pageText = (objs) => canon([...objs.values()].sort((a, b) => (a.id < b.id ? -1 : 1)));
const want = pageText(fromList(teacher.objects));
const same = (objs) => Boolean(objs) && pageText(objs) === want;
// a student that saw a gap or reconnected reads the page again, as the app does
for (const k of [dropped, late, ...kids]) if (!k.objs || k.gaps || k === dropped) { const b = await read(S[stats.indexOf(k)] ?? S[N]); k.readOk = same(fromList(b.objects)); }
const outsiderBoard = await asUser(pgc, OUT, 'select public.live_board($1)', [ITEM]);
const msgs = (await pgc.query("select count(*)::int n from realtime.messages where topic = $1 and extension = 'broadcast'", [`l:${K}`])).rows[0].n;
const live = kids.slice(0, N - 1);
const allLat = live.flatMap((k) => k.lat);
const allDb = live.flatMap((k) => k.latDb);
console.log(JSON.stringify({
  students: N, pushes, push_interval_ms: PUSH_MS, duration_s: DURATION / 1000, objects_on_page: teacher.objects.length,
  page_bytes: JSON.stringify(teacher.objects).length,
  teacher_rpc_ms: { p50: pct(rpcMs, 50), p95: pct(rpcMs, 95), max: Math.max(...rpcMs) },
  end_to_end_ms: { p50: pct(allLat, 50), p95: pct(allLat, 95), p99: pct(allLat, 99), max: Math.max(...allLat) },
  db_to_student_ms: { p50: pct(allDb, 50), p95: pct(allDb, 95), max: Math.max(...allDb) },
  messages_sent_by_db: msgs,
  per_student_received: { min: Math.min(...live.map((k) => k.got)), max: Math.max(...live.map((k) => k.got)) },
  out_of_order: stats.reduce((a, k) => a + k.outOfOrder, 0),
  all_connected_have_teacher_page: live.every((k) => same(k.objs)),
  students_who_had_to_read_again: live.filter((k) => k.needsRead || k.gaps).length,
  messages_per_second_all_students: Math.round(live.reduce((a, k) => a + k.got, 0) / (DURATION / 1000)),
  avg_payload_bytes: Math.round(live.reduce((a, k) => a + k.bytes, 0) / live.reduce((a, k) => a + k.got, 0)),
  kbytes_per_second_all_students: Math.round(live.reduce((a, k) => a + k.bytes, 0) / (DURATION / 1000) / 1024),
  dropped_student: { received: dropped.got, after_read_same: dropped.readOk },
  late_student: { status: late.status, received: late.got, live_same: same(late.objs), after_read_same: late.readOk ?? same(late.objs) },
  outsider: { channel: outsider.status, received: outsider.got, board: outsiderBoard },
}, null, 1));
process.exit(0);
function pct(a, p) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : null; }
