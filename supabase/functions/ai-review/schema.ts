// Structured Output contract (final for Round 1): exactly 8 required fields.
// NO proposed_mistake_tag_ids (decision: not in Round 1, not even an empty array).
import { AiReviewError } from "./errors.ts";

export const VERDICTS = ["correct", "partial", "needs_fix", "incorrect"] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface ReviewResult {
  proposed_verdict: Verdict;
  teacher_analysis: string;
  proposed_student_feedback: string;
  recommend_return_for_revision: boolean;
  return_for_revision_reason: string;
  confidence: number;
  needs_teacher_attention: boolean;
  warnings: string[];
}

export const RESULT_KEYS = [
  "proposed_verdict",
  "teacher_analysis",
  "proposed_student_feedback",
  "recommend_return_for_revision",
  "return_for_revision_reason",
  "confidence",
  "needs_teacher_attention",
  "warnings",
] as const;

// JSON Schema sent to the provider (structured output) — validated AGAIN locally below.
export const RESULT_JSON_SCHEMA = {
  type: "object",
  properties: {
    proposed_verdict: { type: "string", enum: [...VERDICTS] },
    teacher_analysis: { type: "string" },
    proposed_student_feedback: { type: "string" },
    recommend_return_for_revision: { type: "boolean" },
    return_for_revision_reason: { type: "string" },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    needs_teacher_attention: { type: "boolean" },
    warnings: { type: "array", items: { type: "string" } },
  },
  required: [...RESULT_KEYS],
  additionalProperties: false,
};

const MAX_TEXT = 8000;
const MAX_WARNINGS = 10;
const MAX_WARNING_LEN = 500;

const invalid = (why: string) => new AiReviewError("invalid_output", why);

// Validates the provider output. Anything off => invalid_output (never a partial result).
export function validateResult(x: unknown): ReviewResult {
  if (typeof x !== "object" || x === null || Array.isArray(x)) throw invalid("not an object");
  const o = x as Record<string, unknown>;
  const keys = Object.keys(o);
  for (const k of RESULT_KEYS) if (!(k in o)) throw invalid(`missing ${k}`);
  for (const k of keys) if (!(RESULT_KEYS as readonly string[]).includes(k)) throw invalid(`unexpected ${k}`);

  if (typeof o.proposed_verdict !== "string" || !(VERDICTS as readonly string[]).includes(o.proposed_verdict)) {
    throw invalid("bad verdict");
  }
  for (const k of ["teacher_analysis", "proposed_student_feedback"] as const) {
    const v = o[k];
    if (typeof v !== "string" || v.trim() === "" || v.length > MAX_TEXT) throw invalid(`bad ${k}`);
  }
  const reason = o.return_for_revision_reason;
  if (typeof reason !== "string" || reason.length > MAX_TEXT) throw invalid("bad reason");
  if (typeof o.recommend_return_for_revision !== "boolean") throw invalid("bad recommend");
  if (typeof o.needs_teacher_attention !== "boolean") throw invalid("bad attention");
  const c = o.confidence;
  if (typeof c !== "number" || !Number.isFinite(c) || c < 0 || c > 1) throw invalid("bad confidence");
  const w = o.warnings;
  if (!Array.isArray(w) || w.length > MAX_WARNINGS) throw invalid("bad warnings");
  for (const item of w) if (typeof item !== "string" || item.length > MAX_WARNING_LEN) throw invalid("bad warning item");

  return {
    proposed_verdict: o.proposed_verdict as Verdict,
    teacher_analysis: o.teacher_analysis as string,
    proposed_student_feedback: o.proposed_student_feedback as string,
    recommend_return_for_revision: o.recommend_return_for_revision,
    return_for_revision_reason: reason,
    confidence: c,
    needs_teacher_attention: o.needs_teacher_attention,
    warnings: [...(w as string[])],
  };
}
