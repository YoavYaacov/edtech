// Supabase-backed Store.
//  * userClient  — created with the CALLER's JWT and the anon key: every read is subject to RLS,
//                  so a teacher only ever sees submissions of assignments they own.
//  * adminClient — service role, used for ONE thing: inserting the ai_runs audit row
//                  (clients have no INSERT privilege on ai_runs, so a teacher cannot forge runs).
// The service role key never leaves the Edge Function runtime.
import type { RawSubmission, } from "./context.ts";
import type { AuthedUser, RunRecord, Store } from "./handler.ts";

const one = <T>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

// Embedded select — columns are an explicit whitelist. No email / phone / auth data is selected.
export const SUBMISSION_SELECT =
  "id, content, answer:answers(student_id, assignment_question:assignment_questions(" +
  "title, body_md, question_type, programming_language, starter_code, " +
  "assignment:assignments(owner_id), " +
  "solution:assignment_question_solutions(solution_code, explanation_md)))";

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
      };
    },

    async recordRun(run: RunRecord): Promise<string | null> {
      const { data, error } = await adminClient.from("ai_runs").insert(run).select("id").single();
      if (error || !data) throw new Error("record_failed");
      return data.id as string;
    },
  };
}
