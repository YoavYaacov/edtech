// Edge Function: chat-push (M23). Phone notifications for a new chat message, with standard Web Push (VAPID).
// Body: { "message_id": "<uuid>" }, sent by the message's author right after send_chat_message succeeded.
// Body { "op": "key" }: returns the VAPID public key the browser subscribes with.
// The VAPID key pair is created here on first use and kept in Vault (public.push_vapid_keys, migration 20261230000400):
// the private key never passes through a person, a chat or the repo.
// Secrets: ALLOWED_ORIGINS (shared). Optional: VAPID_SUBJECT (defaults to the production address).
// Provided automatically by Supabase: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
// Requires migrations 20261230000300 (push_subscriptions, chat_push_targets) and 20261230000400 (push_vapid_keys).
import { createClient } from "npm:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";
import { handleRequest, type PushResult, type PushTarget, type Store, type Targets } from "./handler.ts";

const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((o) => o.trim()).filter(Boolean);
// this project's own Vercel previews (owned by one account), so a preview can be tried on a phone
const allowedOriginPattern = /^https:\/\/edtech-[a-z0-9-]+-yoavyaacov\.vercel\.app$/;
const subject = Deno.env.get("VAPID_SUBJECT") ?? "https://edtech-one-rho.vercel.app";

const URL_ = Deno.env.get("SUPABASE_URL");
const ANON = Deno.env.get("SUPABASE_ANON_KEY");
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const admin = URL_ && SERVICE ? createClient(URL_, SERVICE, { auth: { persistSession: false } }) : null;

interface StoredKeys { publicKey: JsonWebKey; privateKey: JsonWebKey; applicationServerKey: string }
let stored: Promise<StoredKeys> | null = null;
// the stored key pair, or a new one saved first (first saved wins, so parallel cold starts agree)
function vapidKeys() {
  if (!stored) {
    stored = (async () => {
      if (!admin) throw new Error("no admin client");
      const { data, error } = await admin.rpc("push_vapid_keys", {});
      if (error) throw error;
      if (data) return data as StoredKeys;
      const fresh = await webpush.generateVapidKeys({ extractable: true });
      const candidate = { ...(await webpush.exportVapidKeys(fresh)), applicationServerKey: await webpush.exportApplicationServerKey(fresh) };
      const saved = await admin.rpc("push_vapid_keys", { p_candidate: candidate });
      if (saved.error || !saved.data) throw saved.error ?? new Error("not saved");
      return saved.data as StoredKeys;
    })();
    stored.catch(() => { stored = null; });
  }
  return stored;
}
let server: Promise<webpush.ApplicationServer> | null = null;
function appServer() {
  if (!server) {
    server = vapidKeys()
      .then((k) => webpush.importVapidKeys({ publicKey: k.publicKey, privateKey: k.privateKey }))
      .then((keys) => webpush.ApplicationServer.new({ contactInformation: subject, vapidKeys: keys }));
    server.catch(() => { server = null; });
  }
  return server;
}

async function push(target: PushTarget, payload: string, topic: string): Promise<PushResult> {
  let as: webpush.ApplicationServer;
  try { as = await appServer(); } catch { console.log(JSON.stringify({ event: "chat_push", stage: "keys_failed" })); return "error"; }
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
  let store: Store | null = null;
  if (URL_ && ANON && admin) {
    const userClient = createClient(URL_, ANON, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { persistSession: false },
    });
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
  return handleRequest(req, {
    allowedOrigins, allowedOriginPattern, store, push,
    publicKey: async () => (await vapidKeys()).applicationServerKey,
  });
});
