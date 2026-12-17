// Error contract for ai-review. Only these codes and messages ever reach the client:
// never a raw provider response, never a secret, never a stack trace.
// NOTE: written in "erasable" TypeScript (no parameter properties / enums) so the same
// files run under Deno (Edge Functions) and under `node --test` (local tests).

export type ErrorType =
  | "unauthorized"
  | "forbidden"
  | "bad_request"
  | "not_found"
  | "missing_context"
  | "timeout"
  | "quota_exceeded"
  | "server_overload"
  | "no_connection"
  | "ai_busy" // Gemini failed (overload / quota / network / timeout) on every automatic retry
  | "invalid_output"
  | "provider_error"
  | "server_misconfigured"
  | "internal_error";

export class AiReviewError extends Error {
  errorType: ErrorType;
  constructor(errorType: ErrorType, detail?: string) {
    super(detail ?? errorType);
    this.errorType = errorType;
  }
}

export const HTTP_STATUS: Record<ErrorType, number> = {
  unauthorized: 401,
  forbidden: 403,
  bad_request: 400,
  not_found: 404,
  missing_context: 422,
  timeout: 504,
  quota_exceeded: 429,
  server_overload: 503,
  no_connection: 502,
  ai_busy: 503,
  invalid_output: 502,
  provider_error: 502,
  server_misconfigured: 500,
  internal_error: 500,
};

const AI_UNAVAILABLE = "לא ניתן לבצע כרגע ניתוח AI. אפשר להמשיך לבדוק את התשובה ידנית.";
export const AI_BUSY_MESSAGE =
  "שירות ה-AI (Gemini) עמוס כרגע. ניסינו שוב אוטומטית ולא הצלחנו. אפשר לנסות שוב בעוד כמה דקות, או להמשיך לבדוק ידנית.";

// Fixed, non-technical client messages (Hebrew). No provider text is ever echoed.
export const CLIENT_MESSAGE: Record<ErrorType, string> = {
  unauthorized: "נדרשת התחברות.",
  forbidden: "אין הרשאה לפעולה זו.",
  bad_request: "בקשה לא תקינה.",
  not_found: "ההגשה לא נמצאה.",
  missing_context: "אין מספיק תוכן לניתוח (שאלה או תשובה חסרות). אפשר להמשיך לבדוק ידנית.",
  timeout: AI_UNAVAILABLE,
  quota_exceeded: AI_UNAVAILABLE,
  server_overload: AI_UNAVAILABLE,
  no_connection: AI_UNAVAILABLE,
  ai_busy: AI_BUSY_MESSAGE,
  invalid_output: AI_UNAVAILABLE,
  provider_error: AI_UNAVAILABLE,
  server_misconfigured: AI_UNAVAILABLE,
  internal_error: AI_UNAVAILABLE,
};

// ai_runs.status vocabulary (see migration): ok | error | timeout | quota_exceeded | invalid_output
// ai_busy is stored as status "error" with error_message "ai_busy" (no schema change).
export function runStatusFor(t: ErrorType): "error" | "timeout" | "quota_exceeded" | "invalid_output" {
  if (t === "timeout") return "timeout";
  if (t === "quota_exceeded") return "quota_exceeded";
  if (t === "invalid_output") return "invalid_output";
  return "error";
}
