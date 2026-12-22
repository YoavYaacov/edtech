// Supabase-backed Store.
//  * userClient  — created with the CALLER's JWT and the anon key: every read is subject to RLS,
//                  so a teacher only ever sees submissions of assignments they own.
//  * adminClient — service role, used for ONE thing: inserting the ai_runs audit row
//                  (clients have no INSERT privilege on ai_runs, so a teacher cannot forge runs).
// The service role key never leaves the Edge Function runtime.
import type { RawActivity, RawSubmission } from "./context.ts";
import type { AuthedUser, RunRecord, Store } from "./handler.ts";

const one = <T>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

// Embedded select — columns are an explicit whitelist. No email / phone / auth data is selected.
export const SUBMISSION_SELECT =
  "id, content, attempt_number, submitted_at, answer:answers(student_id, assignment_question:assignment_questions(" +
  "id, title, body_md, question_type, programming_language, starter_code, " +
  "assignment:assignments(id, owner_id, course:courses(title, programming_language)), " +
  "solution:assignment_question_solutions(solution_code, explanation_md)))";

// Work-process counters (M15). Counts and times only — the table has no content column.
export const ACTIVITY_SELECT = "first_opened_at, active_seconds, paste_count, pasted_chars, max_paste_chars";

// Optional context: any failure (RLS, a table that does not exist yet, network) yields the fallback,
// so a missing piece of context never blocks a review.
async function safe<T>(fallback: T, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}
const before = (at: string | null | undefined, limit: string | null | undefined) =>
  !limit || (!!at && Date.parse(at) <= Date.parse(limit));

// deno-lint-ignore no-explicit-any
export function createStore(userClient: any, adminClient: any): Store {
  return {
    async authenticate(_authHeader: string): Promise<AuthedUser | null> {
      const { data, error } = await userClient.auth.getUser();
      if (error || !data?.user) return null;
      return { id: data.user.id, email: data.user.email ?? null };
    },

    async getProfile(userId: string) {
      const { data, error } = await userClient.from("profiles").select("role, full_name").eq("id", userId).maybeSingle();
      if (error || !data) return null;
      return { role: data.role ?? null, full_name: data.full_name ?? null };
    },

    async loadSubmission(submissionId: string): Promise<RawSubmission | null> {
      const { data, error } = await userClient.from("answer_submissions").select(SUBMISSION_SELECT).eq("id", submissionId).maybeSingle();
      if (error) throw new Error("load_failed");
      if (!data) return null;
      const answer = one(data.answer);
      const aq = one(answer?.assignment_question);
      if (!answer || !aq) return null;
      const assignment = one(aq.assignment);
      const solution = one(aq.solution);

      // Student's display name is read ONLY so it can be redacted from the payload (never sent).
      let studentName: string | null = null;
      if (answer.student_id) {
        const p = await userClient.from("profiles").select("full_name").eq("id", answer.student_id).maybeSingle();
        studentName = p.data?.full_name ?? null;
      }
      const aqId: string | null = aq.id ?? null;
      const studentId: string | null = answer.student_id ?? null;
      const submittedAt: string | null = data.submitted_at ?? null;
      const course = one(assignment?.course);

      // Hints / solution / final answer the student had before this attempt (teacher-owned rows, RLS).
      type Reveal = { kind: string; level: number | null; revealed_at: string | null };
      const reveals: Reveal[] = aqId && studentId
        ? await safe([] as Reveal[], async () => {
          const r = await userClient.from("question_reveals").select("kind, level, revealed_at")
            .eq("assignment_question_id", aqId).eq("student_id", studentId);
          if (r.error) throw r.error;
          return (r.data ?? []).filter((x: Reveal) => before(x.revealed_at, submittedAt));
        })
        : [];
      const hintLevels = new Set(reveals.filter((x) => x.kind === "hint").map((x) => x.level));
      const hintsBefore: string[] = hintLevels.size && aqId
        ? await safe([] as string[], async () => {
          const r = await userClient.from("assignment_question_hints").select("level, content_md").eq("assignment_question_id", aqId);
          if (r.error) throw r.error;
          return (r.data ?? [])
            .filter((h: { level: number }) => hintLevels.has(h.level))
            .sort((a: { level: number }, b: { level: number }) => a.level - b.level)
            .map((h: { content_md: string | null }) => h.content_md ?? "");
        })
        : [];

      // Topics the assignment's classes marked "learning now" / "learned" (titles only).
      const topics = assignment?.id
        ? await safe({ learning: [] as string[], learned: [] as string[] }, async () => {
          const ac = await userClient.from("assignment_classes").select("class_id").eq("assignment_id", assignment.id);
          if (ac.error) throw ac.error;
          const classIds = (ac.data ?? []).map((x: { class_id: string }) => x.class_id);
          if (!classIds.length) return { learning: [], learned: [] };
          const st = await userClient.from("topic_study_status").select("topic_id, status").in("class_id", classIds);
          if (st.error) throw st.error;
          const rows = (st.data ?? []) as { topic_id: string; status: string }[];
          if (!rows.length) return { learning: [], learned: [] };
          const tp = await userClient.from("topics").select("id, title").in("id", [...new Set(rows.map((x) => x.topic_id))]);
          if (tp.error) throw tp.error;
          const title = new Map(((tp.data ?? []) as { id: string; title: string }[]).map((x) => [x.id, x.title]));
          const pick = (status: string) => rows.filter((x) => x.status === status).map((x) => title.get(x.topic_id)).filter(Boolean) as string[];
          const learning = pick("learning");
          return { learning, learned: pick("learned").filter((x) => !learning.includes(x)) };
        })
        : { learning: [], learned: [] };

      const activity: RawActivity | null = aqId && studentId
        ? await safe(null, async () => {
          const r = await userClient.from("answer_activity").select(ACTIVITY_SELECT)
            .eq("assignment_question_id", aqId).eq("student_id", studentId).maybeSingle();
          if (r.error) throw r.error;
          return (r.data as RawActivity | null) ?? null;
        })
        : null;

      return {
        submission_id: data.id,
        owner_id: assignment?.owner_id ?? null,
        student_id: answer.student_id ?? null,
        student_name: studentName,
        content: data.content ?? "",
        title: aq.title ?? null,
        body_md: aq.body_md ?? null,
        question_type: aq.question_type ?? null,
        programming_language: aq.programming_language ?? null,
        starter_code: aq.starter_code ?? null,
        solution_code: solution?.solution_code ?? null,
        explanation_md: solution?.explanation_md ?? null,
        attempt_number: data.attempt_number ?? null,
        submitted_at: submittedAt,
        course_title: course?.title ?? null,
        course_language: course?.programming_language ?? null,
        topics_learning: topics.learning,
        topics_learned: topics.learned,
        hints_before: hintsBefore,
        solution_seen_before: reveals.some((x) => x.kind === "solution"),
        final_answer_seen_before: reveals.some((x) => x.kind === "answer"),
        activity,
      };
    },

    async recordRun(run: RunRecord): Promise<string | null> {
      const { data, error } = await adminClient.from("ai_runs").insert(run).select("id").single();
      if (error || !data) throw new Error("record_failed");
      return data.id as string;
    },
  };
}
