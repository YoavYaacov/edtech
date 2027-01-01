import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPayload, handleRequest } from "../../functions/chat-push/handler.ts";
import type { HandlerDeps, PushResult, PushTarget, Store, Targets } from "../../functions/chat-push/handler.ts";

const AUTHOR = "00000000-0000-4000-8000-0000000000a1";
const MSG = "00000000-0000-4000-8000-000000000091";
const THREAD = "00000000-0000-4000-8000-0000000000f1";
const sub = (n: string, role: "teacher" | "student" = "student"): PushTarget => ({ endpoint: `https://push.example/${n}`, p256dh: "k", auth: "a", role });
const TARGETS: Targets = { thread_id: THREAD, kind: "direct", author_name: "יואב יעקב", class_title: null, subs: [sub("s1")] };

interface Opts { user?: { id: string } | null; targets?: Targets | null; targetsThrow?: boolean; results?: Record<string, PushResult>; noPush?: boolean; key?: string | null }
function harness(o: Opts = {}) {
  const calls: string[] = []; const pushed: { endpoint: string; payload: unknown; topic: string }[] = []; const removed: string[][] = [];
  const store: Store = {
    authenticate: async () => (calls.push("auth"), o.user === undefined ? { id: AUTHOR } : o.user),
    targets: async (m, a) => { calls.push(`targets:${m}:${a}`); if (o.targetsThrow) throw new Error("x"); return o.targets === undefined ? TARGETS : o.targets; },
    removeEndpoints: async (e) => { removed.push(e); },
  };
  const push = async (t: PushTarget, payload: string, topic: string): Promise<PushResult> => {
    pushed.push({ endpoint: t.endpoint, payload: JSON.parse(payload), topic });
    const r = o.results?.[t.endpoint.split("/").pop()!] ?? "ok"; if (r === ("throw" as PushResult)) throw new Error("boom"); return r;
  };
  const deps: HandlerDeps = { allowedOrigins: ["https://app.example"], allowedOriginPattern: /^https:\/\/edtech-[a-z0-9-]+-yoavyaacov\.vercel\.app$/, store, push: o.noPush ? null : push, publicKey: async () => (o.key === undefined ? "PUBKEY" : o.key), log: () => {} };
  return { deps, calls, pushed, removed };
}
const post = (body: unknown, origin = "https://app.example") => new Request("https://fn.example/chat-push", { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: typeof body === "string" ? body : JSON.stringify(body) });

test("not signed in: 401 and nothing read or sent", async () => {
  const h = harness({ user: null });
  const r = await handleRequest(post({ message_id: MSG }), h.deps);
  assert.equal(r.status, 401); assert.deepEqual(h.calls, ["auth"]); assert.equal(h.pushed.length, 0);
});

test("bad input: 400", async () => {
  for (const b of [{}, { message_id: "x" }, "nope", [MSG], { message_id: 5 }]) {
    const h = harness(); const r = await handleRequest(post(b), h.deps);
    assert.equal(r.status, 400, JSON.stringify(b)); assert.equal(h.pushed.length, 0);
  }
});

test("the database decides who; the caller is passed as the author", async () => {
  const h = harness(); const r = await handleRequest(post({ message_id: MSG }), h.deps);
  assert.equal(r.status, 200); assert.ok(h.calls.includes(`targets:${MSG}:${AUTHOR}`));
  assert.deepEqual(await r.json(), { ok: true, sent: 1, gone: 0, failed: 0 });
});

test("nothing to send (not author, old, repeated): 200, no push", async () => {
  for (const t of [null, { ...TARGETS, subs: [] }]) {
    const h = harness({ targets: t }); const r = await handleRequest(post({ message_id: MSG }), h.deps);
    assert.equal(r.status, 200); assert.equal(h.pushed.length, 0); assert.deepEqual(await r.json(), { ok: true, sent: 0 });
  }
});

test("payload: name and 'new message' only, link by role, same topic per chat", async () => {
  const h = harness({ targets: { ...TARGETS, subs: [sub("s1"), sub("t1", "teacher")] } });
  await handleRequest(post({ message_id: MSG }), h.deps);
  assert.deepEqual(h.pushed[0].payload, { title: "יואב יעקב", body: "הודעה חדשה", url: `/student/chat/${THREAD}`, tag: `chat-${THREAD}` });
  assert.equal((h.pushed[1].payload as { url: string }).url, `/teacher/chat/${THREAD}`);
  assert.equal(h.pushed[0].topic, THREAD.replace(/-/g, "")); assert.equal(h.pushed[0].topic.length, 32);
});

test("class chat: class name as title, sender in the body", () => {
  const p = buildPayload({ ...TARGETS, kind: "class", class_title: "יא׳ 1", author_name: "נועה" }, "student");
  assert.equal(p.title, "יא׳ 1"); assert.equal(p.body, "נועה: הודעה חדשה");
  const q = buildPayload({ ...TARGETS, author_name: "" }, "teacher");
  assert.equal(q.title, "הבנתי"); assert.equal(q.body, "הודעה חדשה");
});

test("gone devices are removed; one failure does not stop the others", async () => {
  const h = harness({ targets: { ...TARGETS, subs: [sub("a"), sub("b"), sub("c"), sub("d")] }, results: { b: "gone", c: "error", d: "throw" as PushResult } });
  const r = await handleRequest(post({ message_id: MSG }), h.deps);
  assert.deepEqual(await r.json(), { ok: true, sent: 1, gone: 1, failed: 2 });
  assert.deepEqual(h.removed, [["https://push.example/b"]]);
});

test("database error: 500, nothing sent", async () => {
  const h = harness({ targetsThrow: true }); const r = await handleRequest(post({ message_id: MSG }), h.deps);
  assert.equal(r.status, 500); assert.equal(h.pushed.length, 0);
});

test("not configured (no keys): 500", async () => {
  const h = harness({ noPush: true }); const r = await handleRequest(post({ message_id: MSG }), h.deps);
  assert.equal(r.status, 500);
});

test("CORS: listed origins and this project's previews only", async () => {
  const ok = await handleRequest(post({ message_id: MSG }, "https://edtech-git-x-yoavyaacov.vercel.app"), harness().deps);
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), "https://edtech-git-x-yoavyaacov.vercel.app");
  const no = await handleRequest(post({ message_id: MSG }, "https://evil.example"), harness().deps);
  assert.equal(no.headers.get("Access-Control-Allow-Origin"), "");
  const no2 = await handleRequest(post({ message_id: MSG }, "https://edtech-x-other.vercel.app"), harness().deps);
  assert.equal(no2.headers.get("Access-Control-Allow-Origin"), "");
  const pre = await handleRequest(new Request("https://fn.example/chat-push", { method: "OPTIONS", headers: { Origin: "https://app.example" } }), harness().deps);
  assert.equal(pre.status, 200); assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "https://app.example");
});

test("op key: signed-in users get the public key; nothing is sent", async () => {
  const h = harness(); const r = await handleRequest(post({ op: "key" }), h.deps);
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { public_key: "PUBKEY" }); assert.equal(h.pushed.length, 0);
  assert.ok(!h.calls.some((c) => c.startsWith("targets")));
  const anon = harness({ user: null }); assert.equal((await handleRequest(post({ op: "key" }), anon.deps)).status, 401);
  const none = harness({ key: null }); assert.equal((await handleRequest(post({ op: "key" }), none.deps)).status, 500);
});
