// chat-push: after a chat message is sent, the sender's app asks this function to notify the other side's phones.
// Pure request logic; the database and the push sending are injected (index.ts wires the real ones, tests fake them).
// What reaches the phone: the sender's name (and the class name in a class chat) and "הודעה חדשה". Never the text.
// Who may trigger it: only the message's own author, within 2 minutes, once per message (checked in the database by
// public.chat_push_targets, which also picks the recipients by current access).

export interface PushTarget { endpoint: string; p256dh: string; auth: string; role: "teacher" | "student" }
export interface Targets {
  thread_id: string;
  kind: "direct" | "class";
  author_name: string | null;
  class_title: string | null;
  subs: PushTarget[];
}
export interface Store {
  authenticate(): Promise<{ id: string } | null>;
  targets(messageId: string, authorId: string): Promise<Targets | null>;
  removeEndpoints(endpoints: string[]): Promise<void>;
}
export type PushResult = "ok" | "gone" | "error";
export interface HandlerDeps {
  allowedOrigins: string[];
  allowedOriginPattern?: RegExp | null;
  store: Store | null;
  push: ((target: PushTarget, payload: string, topic: string) => Promise<PushResult>) | null;
  // the VAPID public key the browser subscribes with (created on first use, kept in Vault)
  publicKey?: (() => Promise<string | null>) | null;
  log?: (entry: Record<string, unknown>) => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEW_MESSAGE = "הודעה חדשה";

function allowed(origin: string | null, deps: HandlerDeps) {
  return Boolean(origin && (deps.allowedOrigins.includes(origin) || deps.allowedOriginPattern?.test(origin)));
}
function cors(origin: string | null, deps: HandlerDeps) {
  return {
    "Access-Control-Allow-Origin": allowed(origin, deps) ? origin! : "",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// The notification itself, per recipient role (the link opens the conversation in that role's area).
export function buildPayload(t: Targets, role: "teacher" | "student") {
  const author = (t.author_name ?? "").trim();
  const isClass = t.kind === "class";
  const title = isClass ? ((t.class_title ?? "").trim() || author || "הבנתי") : (author || "הבנתי");
  const body = isClass && author ? `${author}: ${NEW_MESSAGE}` : NEW_MESSAGE;
  return { title, body, url: `/${role}/chat/${t.thread_id}`, tag: `chat-${t.thread_id}` };
}

export async function handleRequest(req: Request, deps: HandlerDeps): Promise<Response> {
  const origin = req.headers.get("Origin");
  const log = deps.log ?? ((e) => console.log(JSON.stringify(e)));
  const send = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors(origin, deps), "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin, deps) });
  if (req.method !== "POST") return send({ error: "method_not_allowed" }, 405);
  if (!deps.store || !deps.push) return send({ error: "server_misconfigured" }, 500);

  const user = await deps.store.authenticate().catch(() => null);
  if (!user) return send({ error: "unauthorized" }, 401);

  let messageId = "";
  let op = "";
  try {
    const body = await req.json();
    const ok = body && typeof body === "object" && !Array.isArray(body);
    messageId = ok && typeof body.message_id === "string" ? body.message_id : "";
    op = ok && typeof body.op === "string" ? body.op : "";
  } catch { /* handled below */ }
  if (op === "key") {
    const key = await (deps.publicKey ?? (async () => null))().catch(() => null);
    if (!key) { log({ event: "chat_push", stage: "key_failed" }); return send({ error: "failed" }, 500); }
    return send({ public_key: key }, 200);
  }
  if (!UUID_RE.test(messageId)) return send({ error: "bad_request" }, 400);

  let targets: Targets | null;
  try {
    targets = await deps.store.targets(messageId, user.id);
  } catch {
    log({ event: "chat_push", stage: "targets_failed" });
    return send({ error: "failed" }, 500);
  }
  if (!targets || !Array.isArray(targets.subs) || targets.subs.length === 0) return send({ ok: true, sent: 0 }, 200);

  const topic = targets.thread_id.replace(/-/g, "").slice(0, 32); // a newer push for the same chat replaces an undelivered one
  const results = await Promise.all(targets.subs.map((s) =>
    deps.push!(s, JSON.stringify(buildPayload(targets!, s.role)), topic).catch((): PushResult => "error")));
  const gone = targets.subs.filter((_, i) => results[i] === "gone").map((s) => s.endpoint);
  if (gone.length > 0) await deps.store.removeEndpoints(gone).catch(() => log({ event: "chat_push", stage: "cleanup_failed" }));
  const sent = results.filter((r) => r === "ok").length;
  const failed = results.filter((r) => r === "error").length;
  if (failed > 0) log({ event: "chat_push", stage: "some_failed", failed });
  return send({ ok: true, sent, gone: gone.length, failed }, 200);
}
