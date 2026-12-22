import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { handleRequest } from "../../functions/ai-review/handler.ts";
import { createStore, SUBMISSION_SELECT } from "../../functions/ai-review/store.ts";
import { GOOD_RESULT, SUBMISSION_ID, STUDENT_ID, TEACHER_ID, harness, post, rawSubmission } from "./helpers.ts";

const ROOT = resolve(import.meta.dirname!, "../../..");
const FN_DIR = join(ROOT, "supabase/functions/ai-review");
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

test("L. AI Review performs no workflow action: the store exposes no write besides the audit row", async () => {
  const h = harness();
  await handleRequest(post({ submission_id: SUBMISSION_ID }), h.deps);
  assert.deepEqual(h.calls, ["authenticate", "getProfile", "loadSubmission", "recordRun"]);
  assert.deepEqual(Object.keys(h.deps.store!).sort(), ["authenticate", "getProfile", "loadSubmission", "recordRun"]);
});

test("L2. source scan: function code never calls feedback/return/release/notification RPCs or writes other tables", () => {
  const code = walk(FN_DIR).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(f, "utf8")).join("\n");
  for (const forbidden of [".rpc(", "save_feedback", "release_feedback", "release_ready_feedback", "return_for_revision(", "return_for_revision'", "submit_answer", "notifications", "VITE_"]) {
    assert.ok(!code.includes(forbidden), `forbidden reference: ${forbidden}`);
  }
  // only table writes: ai_runs insert
  assert.deepEqual([...code.matchAll(/\.(insert|update|upsert|delete)\(/g)].map((m) => m[1]), ["insert"]);
  assert.ok(/from\("ai_runs"\)\.insert/.test(code));
});

test("M. recommend_return_for_revision=true + needs_fix is returned as DATA only: no return call, nothing but the audit row is written", async () => {
  const rec = { ...GOOD_RESULT, proposed_verdict: "needs_fix" as const, recommend_return_for_revision: true, return_for_revision_reason: "כדאי לתקן." };
  const h = harness({ providerResult: rec });
  const res = await handleRequest(post({ submission_id: SUBMISSION_ID }), h.deps);
  const body = await res.json();
  assert.equal(body.result.recommend_return_for_revision, true);
  assert.equal(body.result.proposed_verdict, "needs_fix");
  assert.deepEqual(h.calls, ["authenticate", "getProfile", "loadSubmission", "recordRun"]);
});

test("M2. confidence is stored for traceability only (no automation branch on it)", async () => {
  for (const c of [0, 1]) {
    const h = harness({ providerResult: { ...GOOD_RESULT, confidence: c } });
    assert.equal((await handleRequest(post({ submission_id: SUBMISSION_ID }), h.deps)).status, 200);
    assert.deepEqual(h.calls, ["authenticate", "getProfile", "loadSubmission", "recordRun"]);
  }
  const code = walk(FN_DIR).filter((f) => f.endsWith("handler.ts")).map((f) => readFileSync(f, "utf8")).join("\n");
  assert.ok(!/\.confidence/.test(code.replace(/\/\/.*$/gm, "")));
});

test("N. existing app untouched: from src/, ONLY the Round 1B client module + its thin reviewApi wrapper refer to ai-review; no migration alters ai_runs", () => {
  // Round 1A asserted "no reference at all". Round 1B adds exactly one production reference point.
  const allowed = ["src/features/review/aiReviewClient.js", "src/features/review/reviewApi.js"]; // client + its thin wrapper
  const refs = walk(join(ROOT, "src"))
    .filter((f) => readFileSync(f, "utf8").includes("ai-review"))
    .map((f) => f.slice(ROOT.length + 1))
    .filter((f) => !f.includes("/__tests__/"));
  assert.deepEqual(refs, allowed);
  // ai_runs itself was created by 20260929000100_ai_runs.sql (applied 29.09.2026, listed in migrations/README.md).
  // No migration in the repo may alter, drop or re-create ai_runs.
  const mig = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
  assert.ok(mig.length > 0);
  for (const f of mig) {
    if (f === "20260929000100_ai_runs.sql") continue;
    assert.ok(!/(alter|drop|create|truncate)\s+(table|policy|trigger|index)[^;]*ai_runs/i.test(readFileSync(join(ROOT, "supabase/migrations", f), "utf8")), f);
  }
});

// ---- store: reads via the caller client (RLS), service role only for the audit insert ----
function fakeClient(tables: Record<string, any>, log: string[], name: string) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: TEACHER_ID, email: "t@x.invalid" } }, error: null }) },
    from(table: string) {
      const q: any = { table, filters: {} as Record<string, unknown> };
      q.select = (cols: string) => { log.push(`${name}.select(${table}):${cols}`); q.cols = cols; return q; };
      q.eq = (k: string, v: unknown) => { q.filters[k] = v; return q; };
      q.maybeSingle = async () => ({ data: tables[table] ?? null, error: null });
      q.single = async () => ({ data: tables[table] ?? null, error: null });
      q.insert = (row: unknown) => { log.push(`${name}.insert(${table})`); q.row = row; return q; };
      return q;
    },
  };
}

test("store: assembles a RawSubmission from embedded rows (object or array embeds) and never selects PII columns", async () => {
  const log: string[] = [];
  const submissionRow = {
    id: SUBMISSION_ID, content: "answer",
    answer: { student_id: STUDENT_ID, assignment_question: {
      title: "t", body_md: "b", question_type: "code", programming_language: "java", starter_code: "s",
      assignment: [{ owner_id: TEACHER_ID }], solution: { solution_code: "sol", explanation_md: "exp" } } },
  };
  const user = fakeClient({ answer_submissions: submissionRow, profiles: { full_name: "Dana", role: "teacher" } }, log, "user");
  const admin = fakeClient({ ai_runs: { id: "run-9" } }, log, "admin");
  const store = createStore(user, admin);
  const raw = await store.loadSubmission(SUBMISSION_ID);
  assert.deepEqual(raw, {
    submission_id: SUBMISSION_ID, owner_id: TEACHER_ID, student_id: STUDENT_ID, student_name: "Dana", content: "answer",
    title: "t", body_md: "b", question_type: "code", programming_language: "java", starter_code: "s",
    solution_code: "sol", explanation_md: "exp",
    attempt_number: null, submitted_at: null, course_title: null, course_language: null,
    topics_learning: [], topics_learned: [], hints_before: [], solution_seen_before: false, final_answer_seen_before: false,
    activity: null,
  });
  assert.ok(!/email|phone|auth\.|parent|family/i.test(SUBMISSION_SELECT));
  assert.ok(log.filter((l) => l.startsWith("user.select(profiles)")).every((l) => l.endsWith(":full_name")));
  assert.equal(await store.recordRun({ ...({} as any) }), "run-9");
  assert.ok(log.includes("admin.insert(ai_runs)"));
  assert.ok(!log.some((l) => l.startsWith("user.insert")), "caller client never writes");
});

test("store: RLS hides the row -> null (not found)", async () => {
  const store = createStore(fakeClient({}, [], "user"), fakeClient({}, [], "admin"));
  assert.equal(await store.loadSubmission(SUBMISSION_ID), null);
});

// Richer fake: chained filters, awaitable lists, per-table rows.
function listClient(rows: Record<string, any[]>, log: string[], fail: string[] = []) {
  return {
    from(table: string) {
      const filters: [string, string, unknown][] = [];
      const match = () => (rows[table] ?? []).filter((r) => filters.every(([op, k, v]) =>
        op === "eq" ? r[k] === v : (v as unknown[]).includes(r[k])));
      const res = (data: unknown) => (fail.includes(table) ? { data: null, error: { message: "relation does not exist" } } : { data, error: null });
      const q: any = {
        select(cols: string) { log.push(`select(${table}):${cols}`); return q; },
        eq(k: string, v: unknown) { filters.push(["eq", k, v]); return q; },
        in(k: string, v: unknown[]) { filters.push(["in", k, v]); return q; },
        maybeSingle: async () => res(match()[0] ?? null),
        then(ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) { return Promise.resolve(res(match())).then(ok, bad); },
      };
      return q;
    },
  };
}

const AQ = "00000000-0000-4000-8000-0000000000c1";
const ASG = "00000000-0000-4000-8000-0000000000e1";
const fullRows = (over: Record<string, any[]> = {}) => ({
  answer_submissions: [{ id: SUBMISSION_ID, content: "ans", attempt_number: 2, submitted_at: "2026-12-20T10:30:00Z",
    answer: { student_id: STUDENT_ID, assignment_question: { id: AQ, title: "t", body_md: "b", question_type: "text", programming_language: null,
      starter_code: "", assignment: { id: ASG, owner_id: TEACHER_ID, course: { title: "מתמטיקה 5 יח\"ל", programming_language: null } }, solution: null } } }],
  profiles: [{ id: STUDENT_ID, full_name: "Dana" }],
  question_reveals: [
    { assignment_question_id: AQ, student_id: STUDENT_ID, kind: "hint", level: 1, revealed_at: "2026-12-20T10:00:00Z" },
    { assignment_question_id: AQ, student_id: STUDENT_ID, kind: "hint", level: 2, revealed_at: "2026-12-20T11:00:00Z" }, // after: ignored
    { assignment_question_id: AQ, student_id: STUDENT_ID, kind: "solution", level: null, revealed_at: "2026-12-20T10:10:00Z" },
  ],
  assignment_question_hints: [{ assignment_question_id: AQ, level: 2, content_md: "h2" }, { assignment_question_id: AQ, level: 1, content_md: "h1" }],
  assignment_classes: [{ assignment_id: ASG, class_id: "k1" }],
  topic_study_status: [{ class_id: "k1", topic_id: "t1", status: "learning" }, { class_id: "k1", topic_id: "t2", status: "learned" },
    { class_id: "k9", topic_id: "t3", status: "learned" }],
  topics: [{ id: "t1", title: "נגזרות" }, { id: "t2", title: "פונקציות" }, { id: "t3", title: "אחר" }],
  answer_activity: [{ assignment_question_id: AQ, student_id: STUDENT_ID, first_opened_at: "2026-12-20T10:20:00Z", active_seconds: 300,
    paste_count: 1, pasted_chars: 3, max_paste_chars: 3 }],
  ...over,
});

test("store v3: course, class topics, aids before this attempt and work-process counters are loaded under RLS", async () => {
  const log: string[] = [];
  const store = createStore(listClient(fullRows(), log), fakeClient({}, [], "admin"));
  const raw = (await store.loadSubmission(SUBMISSION_ID))!;
  assert.equal(raw.course_title, "מתמטיקה 5 יח\"ל");
  assert.deepEqual(raw.topics_learning, ["נגזרות"]);
  assert.deepEqual(raw.topics_learned, ["פונקציות"]);
  assert.deepEqual(raw.hints_before, ["h1"], "only hints opened before this attempt");
  assert.equal(raw.solution_seen_before, true);
  assert.equal(raw.final_answer_seen_before, false);
  assert.equal(raw.attempt_number, 2);
  assert.deepEqual(raw.activity, { assignment_question_id: AQ, student_id: STUDENT_ID, first_opened_at: "2026-12-20T10:20:00Z",
    active_seconds: 300, paste_count: 1, pasted_chars: 3, max_paste_chars: 3 });
  assert.ok(log.includes("select(answer_activity):first_opened_at, active_seconds, paste_count, pasted_chars, max_paste_chars"));
  assert.ok(!log.some((l) => /email|phone/.test(l)));
});

test("store v3: optional context that fails (e.g. answer_activity before M15) never blocks the review", async () => {
  const store = createStore(listClient(fullRows(), [], ["answer_activity", "topic_study_status", "question_reveals"]), fakeClient({}, [], "admin"));
  const raw = (await store.loadSubmission(SUBMISSION_ID))!;
  assert.equal(raw.content, "ans");
  assert.equal(raw.activity, null);
  assert.deepEqual(raw.topics_learning, []);
  assert.deepEqual(raw.hints_before, []);
  assert.equal(raw.solution_seen_before, false);
});
