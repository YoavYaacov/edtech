// Load test of the live lesson (M28) against a LOCAL Supabase Realtime + Postgres (docker), never the live project.
// N students (each with its own socket, like N phones) watch while the teacher types for DURATION ms.
import { asUser, client, db, sleep } from './common.mjs';
const N = Number(process.env.N ?? 40);
const DURATION = Number(process.env.DURATION ?? 60000);
const PUSH_MS = Number(process.env.PUSH_MS ?? Math.max(400, Math.ceil((N + 1) * 1000 / 80))); // the app's spacing (liveSync.spacingFor)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const T = id(1), COURSE = id(2), K = id(3), OUT = id(9999);
const S = Array.from({ length: N + 1 }, (_, i) => id(1000 + i)); // S[N] = late joiner
const pgc = db(); await pgc.connect();
await pgc.query(`delete from public.live_lessons; delete from public.class_students; delete from public.classes; delete from public.courses;`);
await pgc.query(`insert into public.courses values ($1,$2,'cs'); insert into public.classes (id, owner_id, course_id, title) values ($3,$2,$1,'k')`.replace(/;.*/, ''), [COURSE, T]);
await pgc.query(`insert into public.classes (id, owner_id, course_id, title) values ($1,$2,$3,'k')`, [K, T, COURSE]);
for (const s of S) await pgc.query('insert into public.class_students (class_id, course_id, student_id) values ($1,$2,$3)', [K, COURSE, s]);
const created = await asUser(pgc, T, "select public.live_create($1, 'load', 'java', 'class Main {}', 'live')", [K]);
const LESSON = created.lesson_id;
const st0 = await asUser(pgc, T, 'select public.live_state($1)', [LESSON]);
const ITEM = st0.items[0].id;

const sentAt = new Map();      // seq -> Date.now() before the RPC
const stats = [];
function student(sub, label) {
  const c = client(sub); c.connect();
  const me = { label, c, joined: null, status: null, got: 0, presence: 0, lastSeq: 0, outOfOrder: 0, lat: [], latDb: [], code: null, seqs: [] };
  const t0 = Date.now();
  const ch = c.channel(`l:${K}`, { config: { private: true, ...(process.env.PRESENCE === '1' ? { presence: { key: sub } } : {}) } });
  ch.on('broadcast', { event: 'live' }, ({ payload: p }) => {
    const now = Date.now();
    me.got += 1;
    if (p.s <= me.lastSeq) me.outOfOrder += 1;
    if (me.lastSeq && p.s > me.lastSeq + 1) (me.gaps ??= []).push([me.lastSeq, p.s, p.t]);
    me.lastSeq = Math.max(me.lastSeq, p.s);
    if (sentAt.has(p.s)) me.lat.push(now - sentAt.get(p.s));
    if (p.ts) me.latDb.push(now - p.ts);
    me.bytes = (me.bytes ?? 0) + JSON.stringify(p).length;
    if (p.t === 'code') {
      if (typeof p.c === 'string') { me.code = p.c; me.rev = p.r; }
      else if (Array.isArray(p.d) && p.b === me.rev && me.code != null) { me.code = me.code.slice(0, p.d[0]) + p.d[2] + me.code.slice(p.d[1]); me.rev = p.r; }
      else { me.needsRead = (me.needsRead ?? 0) + 1; me.code = null; }
    }
  });
  ch.on('broadcast', { event: 'fake' }, () => { me.fake = (me.fake ?? 0) + 1; });
  ch.on('presence', { event: 'sync' }, () => { me.presence += 1; });
  ch.subscribe(async (s) => {
    me.status = s; (me.hist ??= []).push(`${Date.now() - t0}:${s}`);
    if (s === 'SUBSCRIBED') { if (!me.joined) me.joined = Date.now() - t0; if (process.env.PRESENCE === '1') { try { await ch.track({ r: 's' }); } catch { /* */ } } }
  });
  me.ch = ch;
  stats.push(me);
  return me;
}
const kids = S.slice(0, N).map((s, i) => student(s, `s${i}`));
// every student starts from the state it reads on join (as the app does)
for (const k of kids) { k.code = st0.items[0].code; k.rev = st0.items[0].rev; }
const outsider = student(OUT, 'outsider');
await sleep(5000);
const joined = kids.filter((k) => k.status === 'SUBSCRIBED').length;
console.log(`joined ${joined}/${N}; outsider: ${outsider.status}; join ms p50 ${pct(kids.map((k) => k.joined ?? 99999), 50)} max ${Math.max(...kids.map((k) => k.joined ?? 99999))}`);

// a student tries to broadcast to the class (must reach nobody)
const sendRes = await kids[0].ch.send({ type: 'broadcast', event: 'fake', payload: { x: 1 } });
await sleep(1000);
console.log(`student broadcast attempt -> ${sendRes}; received by others: ${kids.reduce((a, k) => a + (k.fake ?? 0), 0)}; s0 status history ${kids[0].hist}`);

// typing
const PROGRAM = Array.from({ length: 45 }, (_, i) => `        int value${i} = scanner.nextInt() * ${i} + total; // line ${i}\n`).join('');
let acked = { code: 'class Main {}', rev: 0 };
function diffOne(a, b) { let f = 0; const m = Math.min(a.length, b.length); while (f < m && a.charCodeAt(f) === b.charCodeAt(f)) f++; let ea = a.length, eb = b.length; while (ea > f && eb > f && a.charCodeAt(ea - 1) === b.charCodeAt(eb - 1)) { ea--; eb--; } return { f, t: ea, i: b.slice(f, eb) }; }
let code = process.env.SMALL === '1' ? '' : 'public class Main\n{\n    public static void main(String[] args)\n    {\n';
const start = Date.now();
let pushes = 0, dropAt = DURATION * 0.3, backAt = DURATION * 0.45, lateAt = DURATION * 0.6;
let dropped = null, late = null;
const rpcMs = [];
while (Date.now() - start < DURATION) {
  // the teacher types ~6 characters per batch into a ~2.5 KB program (inserting in the middle, like real editing)
  code = process.env.SMALL === '1' ? `x${pushes}` : (pushes === 0 ? code + PROGRAM : code.slice(0, 200 + pushes * 6) + 'abcdef' + code.slice(200 + pushes * 6));
  const r0 = Date.now();
  // seq this push will get: the lesson's seq + 1 (only the teacher writes, one request at a time)
  const nextSeq = Number((await pgc.query('select seq from public.live_lessons where id = $1', [LESSON])).rows[0].seq) + 1;
  sentAt.set(Number(nextSeq), r0);
  const full = process.env.SMALL === '1' ? code : code + '    }\n}\n';
  const d = diffOne(acked.code, full);
  const res = await asUser(pgc, T, 'select public.live_push($1, $2, $3, null, $4)', [ITEM, full, pushes % 30 + 1, { b: acked.rev, f: d.f, t: d.t, i: d.i }]);
  acked = { code: full, rev: res.rev };
  rpcMs.push(Date.now() - r0);
  if (!res.ok) throw new Error('push failed');
  pushes += 1;
  if (pushes % 15 === 0) {
    await asUser(pgc, T, 'select public.live_push_run($1, $2)', [ITEM, { id: 'r', st: 'running', lines: [{ k: 'out', t: 'x'.repeat(200) }], rev: res.rev }]);
  }
  const el = Date.now() - start;
  if (!dropped && el > dropAt) { dropped = kids[N - 1]; dropped.c.disconnect(); console.log('student s' + (N - 1) + ' drops'); }
  if (dropped && !dropped.back && el > backAt) { dropped.back = true; dropped.c.connect(); console.log('student s' + (N - 1) + ' back'); }
  if (!late && el > lateAt) { late = student(S[N], 'late'); console.log('late student joins'); }
  await sleep(Math.max(0, PUSH_MS - (Date.now() - r0)));
}
const finalCode = process.env.SMALL === '1' ? code : code + '    }\n}\n';
await sleep(3000);
// what a reconnected or late student reads (live_state), as the app does after a gap or on join
for (const k of [dropped, late]) {
  const st = await asUser(pgc, k === late ? S[N] : S[N - 1], 'select public.live_state($1)', [LESSON]);
  k.readCode = st.items[0].code;
}
const outsiderState = await asUser(pgc, OUT, 'select public.live_state($1)', [LESSON]);
const msgs = (await pgc.query("select count(*)::int n from realtime.messages where topic = $1 and extension = 'broadcast'", [`l:${K}`])).rows[0].n;

const live = kids.slice(0, N - 1);
const allLat = live.flatMap((k) => k.lat);
const allDb = live.flatMap((k) => k.latDb);
const totalRecv = stats.reduce((a, k) => a + k.got, 0);
console.log(JSON.stringify({
  students: N, pushes, run_updates: Math.floor(pushes / 15), push_interval_ms: PUSH_MS, duration_s: DURATION / 1000,
  teacher_rpc_ms: { p50: pct(rpcMs, 50), p95: pct(rpcMs, 95), max: Math.max(...rpcMs) },
  end_to_end_ms: { p50: pct(allLat, 50), p95: pct(allLat, 95), p99: pct(allLat, 99), max: Math.max(...allLat) },
  db_to_student_ms: { p50: pct(allDb, 50), p95: pct(allDb, 95), max: Math.max(...allDb) },
  messages_sent_by_db: msgs, messages_received_total: totalRecv,
  per_student_received: { min: Math.min(...live.map((k) => k.got)), max: Math.max(...live.map((k) => k.got)) },
  out_of_order: stats.reduce((a, k) => a + k.outOfOrder, 0),
  all_connected_have_final_code: live.every((k) => k.code === finalCode),
  bytes_per_second_all_students: Math.round(live.reduce((a, k) => a + (k.bytes ?? 0), 0) / (DURATION / 1000)),
  avg_payload_bytes: Math.round(live.reduce((a, k) => a + (k.bytes ?? 0), 0) / live.reduce((a, k) => a + k.got, 0)),
  messages_per_second_all_students: Math.round(live.reduce((a, k) => a + k.got, 0) / (DURATION / 1000)),
  final_code_bytes: finalCode.length,
  students_who_had_to_read_again: live.filter((k) => k.needsRead).map((k) => ({ who: k.label, got: k.got, gaps: k.gaps })),
  gaps: live.filter((k) => k.gaps).map((k) => ({ who: k.label, gaps: k.gaps })),
  s0_hist: kids[0].hist,
  dropped_student: { received: dropped.got, live_code_final: dropped.code === finalCode, after_read_final: dropped.readCode === finalCode },
  late_student: { status: late.status, received: late.got, after_read_final: late.readCode === finalCode },
  outsider: { channel: outsider.status, received: outsider.got, state: outsiderState },
  presence_syncs_per_student_avg: Math.round(live.reduce((a, k) => a + k.presence, 0) / live.length),
}, null, 1));
process.exit(0);
function pct(a, p) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : null; }
