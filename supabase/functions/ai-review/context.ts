// Server-side context assembly + data minimization (decision 123).
// The client sends ONLY submission_id. Everything below is built from the database.
import { AiReviewError } from "./errors.ts";

// What the store returns after loading a submission under the TEACHER's own JWT (RLS applies).
// Identifier fields (owner_id, student_id, *_name, caller_email) are used ONLY for the
// ownership check and for redaction/verification. They are never copied into ReviewPayload.
export interface RawSubmission {
  submission_id: string;
  owner_id: string | null; // assignments.owner_id
  student_id: string | null;
  student_name: string | null;
  content: string; // answer_submissions.content (the immutable attempt)
  title: string | null; // assignment_questions snapshot
  body_md: string | null;
  question_type: string | null;
  programming_language: string | null;
  starter_code: string | null;
  solution_code: string | null;
  explanation_md: string | null;
  // ---- context for v3 (all optional: a missing piece never blocks a review) ----
  attempt_number?: number | null;
  submitted_at?: string | null; // this attempt
  course_title?: string | null;
  course_language?: string | null;
  topics_learning?: string[]; // topic titles the assignment's classes marked "learning now"
  topics_learned?: string[]; // ... marked "learned"
  hints_before?: string[]; // content of hints shown to the student before this attempt
  solution_seen_before?: boolean;
  final_answer_seen_before?: boolean;
  activity?: RawActivity | null; // M15 answer_activity (null before the migration / no data)
}

// Work-process counters recorded in the student's editor (M15). Counts and times only, never content.
export interface RawActivity {
  first_opened_at: string | null;
  active_seconds: number;
  paste_count: number;
  pasted_chars: number;
  max_paste_chars: number;
}

export interface CallerInfo {
  user_id: string;
  full_name: string | null;
  email: string | null;
}

// The ONLY data that may reach the AI provider. Whitelist by construction.
export interface ReviewPayload {
  question: {
    title: string;
    body_md: string;
    question_type: string;
    programming_language: string | null;
    starter_code: string;
  };
  reference: { solution_code: string; explanation_md: string } | null;
  student_answer: string;
  context: {
    course: string; // course title as the teacher named it (e.g. a subject + level)
    subject: "programming" | "general";
    topics_learning: string[];
    topics_learned: string[];
  };
  aids: {
    hints_opened: string[];
    solution_seen_before_submission: boolean;
    final_answer_seen_before_submission: boolean;
  };
  process: {
    attempt_number: number;
    minutes_open_to_submit: number | null;
    active_minutes: number | null;
    paste_count: number;
    pasted_chars: number;
    max_paste_chars: number;
    answer_chars: number;
  } | null;
}

export const PAYLOAD_KEYS = ["question", "reference", "student_answer", "context", "aids", "process"] as const;
export const CONTEXT_KEYS = ["course", "subject", "topics_learning", "topics_learned"] as const;
export const AIDS_KEYS = ["hints_opened", "solution_seen_before_submission", "final_answer_seen_before_submission"] as const;
export const PROCESS_KEYS = [
  "attempt_number", "minutes_open_to_submit", "active_minutes", "paste_count", "pasted_chars", "max_paste_chars", "answer_chars",
] as const;
export const MAX_TOPICS = 60;
const MAX_TOPIC_LEN = 120;
const MAX_HINTS = 5;
const MAX_HINT_LEN = 1500;
export const QUESTION_KEYS = ["title", "body_md", "question_type", "programming_language", "starter_code"] as const;
export const REFERENCE_KEYS = ["solution_code", "explanation_md"] as const;

const REDACTED = "[REDACTED]";
const NAME_MIN_LEN = 3; // shorter "names" would mangle ordinary words/code

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Identifiers that must never appear in the payload.
export function knownIdentifiers(raw: RawSubmission, caller: CallerInfo): { ids: string[]; names: string[] } {
  const clean = (v: string | null | undefined) => (v ?? "").trim();
  const ids = [raw.student_id, raw.owner_id, caller.user_id, raw.submission_id, caller.email]
    .map(clean)
    .filter((v) => v !== "");
  const names = [raw.student_name, caller.full_name].map(clean).filter((v) => v.length >= NAME_MIN_LEN);
  return { ids: [...new Set(ids)], names: [...new Set(names)] };
}

export function redact(text: string, known: { ids: string[]; names: string[] }): string {
  let out = text;
  for (const id of known.ids) out = out.replace(new RegExp(escapeRe(id), "gi"), REDACTED);
  for (const n of known.names) {
    // whole-token match (Unicode-aware; \b is ASCII-only in JS)
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(n)}(?![\\p{L}\\p{N}_])`, "giu"), REDACTED);
  }
  return out;
}

function hasOnlyKeys(o: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(o).every((k) => allowed.includes(k));
}

// Final gate BEFORE any provider call. Fails closed.
export function assertPayloadClean(p: ReviewPayload, known: { ids: string[]; names: string[] }): void {
  const fail = () => new AiReviewError("internal_error", "payload_not_clean");
  if (!hasOnlyKeys(p as unknown as Record<string, unknown>, PAYLOAD_KEYS)) throw fail();
  if (!hasOnlyKeys(p.question as unknown as Record<string, unknown>, QUESTION_KEYS)) throw fail();
  if (p.reference && !hasOnlyKeys(p.reference as unknown as Record<string, unknown>, REFERENCE_KEYS)) throw fail();
  if (!p.context || !hasOnlyKeys(p.context as unknown as Record<string, unknown>, CONTEXT_KEYS)) throw fail();
  if (!p.aids || !hasOnlyKeys(p.aids as unknown as Record<string, unknown>, AIDS_KEYS)) throw fail();
  if (p.process && !hasOnlyKeys(p.process as unknown as Record<string, unknown>, PROCESS_KEYS)) throw fail();
  if (p.process && Object.values(p.process).some((v) => v !== null && typeof v !== "number")) throw fail();
  const s = JSON.stringify(p).toLowerCase();
  for (const id of known.ids) if (s.includes(id.toLowerCase())) throw fail();
  for (const n of known.names) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(n)}(?![\\p{L}\\p{N}_])`, "iu");
    if (re.test(JSON.stringify(p))) throw fail();
  }
}

// Builds the minimized payload from loaded rows. Throws missing_context when the
// question or the student's answer is absent (nothing meaningful to review).
export function assemblePayload(raw: RawSubmission, caller: CallerInfo): ReviewPayload {
  const title = (raw.title ?? "").trim();
  const body = raw.body_md ?? "";
  const answer = raw.content ?? "";
  if (title === "" || raw.title === null || raw.body_md === null || body.trim() === "") {
    throw new AiReviewError("missing_context", "question_missing");
  }
  if (answer.trim() === "") throw new AiReviewError("missing_context", "answer_empty");

  const known = knownIdentifiers(raw, caller);
  const r = (t: string) => redact(t, known);

  const hasRef = !!raw.solution_code?.trim() || !!raw.explanation_md?.trim();
  const titles = (xs: string[] | undefined) =>
    [...new Set((xs ?? []).map((x) => x.trim()).filter(Boolean))].slice(0, MAX_TOPICS).map((x) => r(x.slice(0, MAX_TOPIC_LEN)));
  const programming = !!(raw.programming_language || raw.course_language) || raw.question_type === "code";
  const payload: ReviewPayload = {
    question: {
      title: r(title),
      body_md: r(body),
      question_type: raw.question_type ?? "text",
      programming_language: raw.programming_language ?? null,
      starter_code: r(raw.starter_code ?? ""),
    },
    reference: hasRef ? { solution_code: r(raw.solution_code ?? ""), explanation_md: r(raw.explanation_md ?? "") } : null,
    student_answer: r(answer),
    context: {
      course: r((raw.course_title ?? "").trim().slice(0, 200)),
      subject: programming ? "programming" : "general",
      topics_learning: titles(raw.topics_learning),
      topics_learned: titles(raw.topics_learned),
    },
    aids: {
      hints_opened: (raw.hints_before ?? []).filter((h) => h.trim() !== "").slice(0, MAX_HINTS).map((h) => r(h.slice(0, MAX_HINT_LEN))),
      solution_seen_before_submission: raw.solution_seen_before === true,
      final_answer_seen_before_submission: raw.final_answer_seen_before === true,
    },
    process: processSignals(raw, answer),
  };
  assertPayloadClean(payload, known);
  return payload;
}

const nonNeg = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const minutes = (ms: number) => Math.round((ms / 60000) * 10) / 10;

// Numbers only (no timestamps, no content). null when the app recorded nothing for this answer.
export function processSignals(raw: RawSubmission, answer: string): ReviewPayload["process"] {
  const a = raw.activity;
  if (!a) return null;
  const opened = a.first_opened_at ? Date.parse(a.first_opened_at) : NaN;
  const submitted = raw.submitted_at ? Date.parse(raw.submitted_at) : NaN;
  const span = Number.isFinite(opened) && Number.isFinite(submitted) && submitted >= opened ? minutes(submitted - opened) : null;
  const active = nonNeg(a.active_seconds);
  return {
    attempt_number: Math.max(1, nonNeg(raw.attempt_number ?? 1)),
    minutes_open_to_submit: span,
    active_minutes: active > 0 ? minutes(active * 1000) : null,
    paste_count: nonNeg(a.paste_count),
    pasted_chars: nonNeg(a.pasted_chars),
    max_paste_chars: nonNeg(a.max_paste_chars),
    answer_chars: answer.length,
  };
}

// Stable JSON (sorted keys) => reproducible hash.
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

// input_hash = traceability without storing the input itself.
export async function inputHash(payload: ReviewPayload, promptVersion: string, model: string): Promise<string> {
  const data = new TextEncoder().encode(canonical({ payload, prompt_version: promptVersion, model }));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
