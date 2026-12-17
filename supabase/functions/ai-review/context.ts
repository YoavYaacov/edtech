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
}

export const PAYLOAD_KEYS = ["question", "reference", "student_answer"] as const;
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
  };
  assertPayloadClean(payload, known);
  return payload;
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
