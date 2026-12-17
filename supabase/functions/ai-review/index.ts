// Edge Function: ai-review  (Phase 6, Round 1A — server-side foundation)
// A signed-in TEACHER asks for an AI *proposal* about one submission. The AI proposes,
// the teacher decides: this function never saves feedback, releases anything or returns work.
//
// Body: { "submission_id": "<uuid>" }   (nothing else is accepted)
//
// Secrets (Dashboard → Edge Functions → Secrets):
//   GEMINI_API_KEY    server-side only. never a frontend (browser-exposed) variable.
//   ALLOWED_ORIGINS   already set for invite-student (shared, comma-separated)
// Provided automatically by Supabase: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleRequest } from "./handler.ts";
import { createStore } from "./store.ts";
import { createGeminiAdapter } from "./geminiAdapter.ts";

const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((o) => o.trim()).filter(Boolean);

Deno.serve((req) => {
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const geminiKey = Deno.env.get("GEMINI_API_KEY");

  let store = null;
  if (url && anon && service) {
    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { persistSession: false },
    });
    const adminClient = createClient(url, service, { auth: { persistSession: false } });
    store = createStore(userClient, adminClient);
  }

  return handleRequest(req, {
    allowedOrigins,
    store,
    getProvider: () => (geminiKey ? createGeminiAdapter({ apiKey: geminiKey }) : null),
  });
});
