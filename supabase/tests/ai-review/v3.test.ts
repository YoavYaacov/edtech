// ai-review-v3: AI-use estimate (teacher-only), course/topic context, aids, work-process signals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { assemblePayload, processSignals } from "../../functions/ai-review/context.ts";
import { buildPrompt, SYSTEM_INSTRUCTION } from "../../functions/ai-review/prompt.ts";
import { enforceAiUseSeparation } from "../../functions/ai-review/schema.ts";
import { createGeminiAdapter } from "../../functions/ai-review/geminiAdapter.ts";
import { GOOD_RESULT, STUDENT_NAME, TEACHER_EMAIL, TEACHER_ID, TEACHER_NAME, geminiOk, rawSubmission } from "./helpers.ts";

const caller = { user_id: TEACHER_ID, full_name: TEACHER_NAME, email: TEACHER_EMAIL };
const activity = { first_opened_at: "2026-12-20T10:00:00Z", active_seconds: 95, paste_count: 2, pasted_chars: 400, max_paste_chars: 380 };

test("V1. system instruction: subject-neutral, AI-use rules, strict separation from verdict and student feedback", () => {
  assert.ok(!/private computer-science tutor/.test(SYSTEM_INSTRUCTION));
  assert.match(SYSTEM_INSTRUCTION, /mathematics and computer science/);
  assert.match(SYSTEM_INSTRUCTION, /POSSIBLE AI USE/);
  assert.match(SYSTEM_INSTRUCTION, /Text-only detection is unreliable/);
  assert.match(SYSTEM_INSTRUCTION, /must NOT change proposed_verdict/);
  assert.match(SYSTEM_INSTRUCTION, /NEVER appear, even indirectly, in proposed_student_feedback/);
  assert.match(SYSTEM_INSTRUCTION, /ai_use_likelihood, ai_use_signals/);
  assert.match(SYSTEM_INSTRUCTION, /SECURITY — UNTRUSTED DATA/);
});

test("V2. prompt carries course, topics, aids and process numbers; all of it OUTSIDE the untrusted student block", () => {
  const raw = rawSubmission({
    course_title: "מדעי המחשב י'", topics_learning: ["תנאים"], topics_learned: ["קלט ופלט", "קלט ופלט", " "],
    hints_before: ["בדקו את התנאי"], solution_seen_before: true, attempt_number: 1, submitted_at: "2026-12-20T10:12:30Z", activity,
  });
  const p = assemblePayload(raw, caller);
  assert.deepEqual(p.context, { course: "מדעי המחשב י'", subject: "programming", topics_learning: ["תנאים"], topics_learned: ["קלט ופלט"] });
  assert.deepEqual(p.aids, { hints_opened: ["בדקו את התנאי"], solution_seen_before_submission: true, final_answer_seen_before_submission: false });
  const { user } = buildPrompt(p, "BND");
  const start = user.indexOf("=== STUDENT ANSWER");
  for (const piece of ["Course: מדעי המחשב י'", "- תנאים", "- קלט ופלט", "Hint 1:\nבדקו את התנאי", "Full solution shown before submission: yes",
    "Time from first opening the question to this submission: 12.5 minutes", "Active time with the question on screen: 1.6 minutes",
    "Paste events in the answer editor: 2", "largest single paste: 380"]) {
    const at = user.indexOf(piece);
    assert.ok(at >= 0 && at < start, piece);
  }
  assert.match(user, /10 required fields/);
});

test("V3. math course is 'general'; no activity => 'Not recorded'; no topics => '(none marked)'", () => {
  const p = assemblePayload(rawSubmission({ question_type: "text", programming_language: null, course_title: "מתמטיקה 4 יח\"ל" }), caller);
  assert.equal(p.context.subject, "general");
  assert.equal(p.process, null);
  const { user } = buildPrompt(p, "BND");
  assert.match(user, /Programming question: no/);
  assert.match(user, /Not recorded for this answer\./);
  assert.match(user, /\(none marked\)/);
});

test("V4. process signals: numbers only, a later attempt is flagged, bad/odd values are safe", () => {
  const s = processSignals(rawSubmission({ activity, submitted_at: "2026-12-20T10:30:00Z", attempt_number: 2 }), "abc")!;
  assert.deepEqual(s, { attempt_number: 2, minutes_open_to_submit: 30, active_minutes: 1.6, paste_count: 2, pasted_chars: 400, max_paste_chars: 380, answer_chars: 3 });
  const odd = processSignals(rawSubmission({ activity: { ...activity, first_opened_at: null, active_seconds: -4, paste_count: NaN as any }, submitted_at: null }), "")!;
  assert.equal(odd.minutes_open_to_submit, null);
  assert.equal(odd.active_minutes, null);
  assert.equal(odd.paste_count, 0);
  const { user } = buildPrompt(assemblePayload(rawSubmission({ activity, attempt_number: 3, submitted_at: "2026-12-20T10:05:00Z" }), caller), "B");
  assert.match(user, /Attempt number: 3 \(the counters below include earlier attempts\)/);
});

test("V5. identifiers in topic titles or hints are redacted; payload gate still holds", () => {
  const p = assemblePayload(rawSubmission({ topics_learned: [`נושא של ${STUDENT_NAME}`], hints_before: [`רמז: ${TEACHER_NAME}`] }), caller);
  assert.ok(!JSON.stringify(p).includes(STUDENT_NAME));
  assert.ok(!JSON.stringify(p).includes(TEACHER_NAME));
});

test("V6. separation guard: suspicion leaking into student feedback is flagged; high => attention + a teacher warning; low untouched", () => {
  const leak = enforceAiUseSeparation({ ...GOOD_RESULT, ai_use_likelihood: "medium", proposed_student_feedback: "נראה שהשתמשת ב-ChatGPT." });
  assert.equal(leak.needs_teacher_attention, true);
  assert.equal(leak.warnings.length, 1);
  assert.equal(leak.proposed_verdict, GOOD_RESULT.proposed_verdict, "verdict is never changed");
  const high = enforceAiUseSeparation({ ...GOOD_RESULT, ai_use_likelihood: "high", ai_use_signals: ["הדבקה אחת של כל התשובה"] });
  assert.equal(high.needs_teacher_attention, true);
  assert.equal(high.warnings.length, 1);
  assert.equal(high.proposed_verdict, GOOD_RESULT.proposed_verdict);
  assert.deepEqual(enforceAiUseSeparation(GOOD_RESULT), GOOD_RESULT);
  // a CS question about AI with low likelihood is not flagged
  assert.deepEqual(enforceAiUseSeparation({ ...GOOD_RESULT, proposed_student_feedback: "הסבר טוב על AI." }).warnings, []);
});

test("V7. the guard runs on every provider result", async () => {
  const a = createGeminiAdapter({ apiKey: "k", fetchImpl: (async () => geminiOk({ ...GOOD_RESULT, ai_use_likelihood: "high" })) as any, retry: { maxAttempts: 1 } });
  const r = await a.reviewAnswer(assemblePayload(rawSubmission(), caller));
  assert.equal(r.needs_teacher_attention, true);
  assert.equal(r.ai_use_likelihood, "high");
});
