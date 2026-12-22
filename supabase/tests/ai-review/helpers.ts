// Shared fixtures for the ai-review tests (no network, no Supabase, no Gemini).
import type { RawSubmission } from "../../functions/ai-review/context.ts";
import type { HandlerDeps, RunRecord, Store } from "../../functions/ai-review/handler.ts";
import type { ReviewProvider } from "../../functions/ai-review/provider.ts";
import type { ReviewResult } from "../../functions/ai-review/schema.ts";
import { AiReviewError } from "../../functions/ai-review/errors.ts";

export const TEACHER_ID = "00000000-0000-4000-8000-0000000000a1";
export const OTHER_TEACHER_ID = "00000000-0000-4000-8000-0000000000a2";
export const STUDENT_ID = "00000000-0000-4000-8000-0000000000b1";
export const SUBMISSION_ID = "00000000-0000-4000-8000-0000000000d1";
export const TEACHER_NAME = "יואב מורה";
export const TEACHER_EMAIL = "teacher@example.invalid";
export const STUDENT_NAME = "דנה תלמידה";
export const ORIGIN = "https://app.example";

export const GOOD_RESULT: ReviewResult = {
  proposed_verdict: "partial",
  teacher_analysis: "הפתרון נכון, חסר נקודה-פסיק בסוף שורת ה-return.",
  proposed_student_feedback: "השיטה נכונה. שימו לב לנקודה-פסיק בסוף השורה.",
  recommend_return_for_revision: false,
  return_for_revision_reason: "שגיאה מקומית בלבד.",
  confidence: 0.8,
  needs_teacher_attention: false,
  warnings: [],
  ai_use_likelihood: "low",
  ai_use_signals: [],
};

export function rawSubmission(over: Partial<RawSubmission> = {}): RawSubmission {
  return {
    submission_id: SUBMISSION_ID,
    owner_id: TEACHER_ID,
    student_id: STUDENT_ID,
    student_name: STUDENT_NAME,
    content: "int sum(int a, int b) { return a + b }",
    title: "חיבור שני מספרים",
    body_md: "כתוב פונקציה sum שמחזירה את סכום שני מספרים שלמים.",
    question_type: "code",
    programming_language: "java",
    starter_code: "int sum(int a, int b) {\n}",
    solution_code: "int sum(int a, int b) { return a + b; }",
    explanation_md: "מחזירים a+b.",
    ...over,
  };
}

// A successful Gemini generateContent response whose text is `result` (object => JSON).
export function geminiOk(result: unknown): Response {
  const text = typeof result === "string" ? result : JSON.stringify(result);
  return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

export function harness(opts: {
  user?: { id: string; email: string | null } | null;
  role?: string | null;
  raw?: RawSubmission | null;
  providerResult?: ReviewResult;
  providerError?: AiReviewError;
  recordFails?: boolean;
  noProvider?: boolean;
  noStore?: boolean;
} = {}) {
  const calls: string[] = [];
  const runs: RunRecord[] = [];
  const providerInputs: unknown[] = [];
  const logs: Record<string, unknown>[] = [];
  const user = opts.user === undefined ? { id: TEACHER_ID, email: TEACHER_EMAIL } : opts.user;
  const store: Store = {
    async authenticate() { calls.push("authenticate"); return user; },
    async getProfile() {
      calls.push("getProfile");
      const role = opts.role === undefined ? "teacher" : opts.role;
      return role === null ? null : { role, full_name: TEACHER_NAME };
    },
    async loadSubmission() { calls.push("loadSubmission"); return opts.raw === undefined ? rawSubmission() : opts.raw; },
    async recordRun(r) { calls.push("recordRun"); if (opts.recordFails) throw new Error("x"); runs.push(r); return "run-1"; },
  };
  const provider: ReviewProvider = {
    provider: "google",
    model: "gemini-3.5-flash-lite",
    async reviewAnswer(input) {
      providerInputs.push(input);
      if (opts.providerError) throw opts.providerError;
      return opts.providerResult ?? GOOD_RESULT;
    },
  };
  const deps: HandlerDeps = {
    allowedOrigins: [ORIGIN],
    store: opts.noStore ? null : store,
    getProvider: () => (opts.noProvider ? null : provider),
    now: () => 1000,
    log: (e) => logs.push(e),
  };
  return { deps, calls, runs, providerInputs, logs };
}

export const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://f.invalid/", {
    method: "POST",
    headers: { Origin: ORIGIN, Authorization: "Bearer t", "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
