// Edge Function: chat-push (M23). Phone notifications for a new chat message, with standard Web Push (VAPID).
// Body: { "message_id": "<uuid>" }, sent by the message's author right after send_chat_message succeeded.
// Secrets (Dashboard -> Edge Functions -> Secrets): VAPID_KEYS (JSON {publicKey, privateKey} as JWK, private, never in
// the repo), ALLOWED_ORIGINS (shared). Optional: VAPID_SUBJECT (defaults to the production address).
// Provided automatically by Supabase: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
// Requires migration 20261230000300 (push_subscriptions, chat_push_targets).
import { createClient } from "npm:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";
import { handleRequest, type PushResult, type PushTarget, type Store, type Targets } from "./handler.ts";

const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((o) => o.trim()).filter(Boolean);
// this project's own Vercel previews (owned by one account), so a preview can be tried on a phone
const allowedOriginPattern = /^https:\/\/edtech-[a-z0-9-]+-yoavyaacov\.vercel\.app$/;
const subject = Deno.env.get("VAPID_SUBJECT") ?? "https://edtech-one-rho.vercel.app";

let server: Promise<webpush.ApplicationServer> | null = null;
function appServer() {
  if (!server) {
    const raw = Deno.env.get("VAPID_KEYS");
    if (!raw) return null;
    server = webpush.importVapidKeys(JSON.parse(raw)).then((vapidKeys) =>
      webpush.ApplicationServer.new({ contactInformation: subject, vapidKeys }));
    server.catch(() => { server = null; });
  }
  return server;
}

async function push(target: PushTarget, payload: string, topic: string): Promise<PushResult> {
  const as = await appServer();
  if (!as) return "error";
  try {
    const sub = as.subscribe({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } });
    await sub.pushTextMessage(payload, { ttl: 86400, urgency: webpush.Urgency.High, topic });
    return "ok";
  } catch (e) {
    if (e instanceof webpush.PushMessageError) {
      const status = e.response.status;
      await e.response.body?.cancel().catch(() => {});
      if (status === 404 || status === 410) return "gone";
      console.log(JSON.stringify({ event: "chat_push", stage: "push_failed", status, host: new URL(target.endpoint).host }));
    } else {
      console.log(JSON.stringify({ event: "chat_push", stage: "push_error" }));
    }
    return "error";
  }
}

Deno.serve((req) => {
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let store: Store | null = null;
  if (url && anon && service) {
    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { persistSession: false },
    });
    const admin = createClient(url, service, { auth: { persistSession: false } });
    store = {
      authenticate: async () => {
        const { data, error } = await userClient.auth.getUser();
        return error || !data?.user ? null : { id: data.user.id };
      },
      targets: async (messageId, authorId) => {
        const { data, error } = await admin.rpc("chat_push_targets", { p_message_id: messageId, p_author: authorId });
        if (error) throw error;
        return (data ?? null) as Targets | null;
      },
      removeEndpoints: async (endpoints) => {
        const { error } = await admin.from("push_subscriptions").delete().in("endpoint", endpoints);
        if (error) throw error;
      },
    };
  }
  return handleRequest(req, { allowedOrigins, allowedOriginPattern, store, push: Deno.env.get("VAPID_KEYS") ? push : null });
});
