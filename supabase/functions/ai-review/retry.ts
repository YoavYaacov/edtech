// Automatic retry for Gemini calls (shared by ai-review and ai-variant).
// Up to 3 attempts. Only transient failures are retried: overload (5xx), quota / rate limit
// (429), network failure and timeout. Configuration errors (4xx), invalid output and our own
// errors are never retried. Every attempt gets a timeout that fits the remaining total
// budget, so the whole call always finishes before the client gives up.
// When all attempts fail on transient errors, the caller turns it into "ai_busy".
// Erasable TypeScript: runs under Deno and `node --test`.

export const RETRYABLE_TYPES: readonly string[] = ["server_overload", "quota_exceeded", "no_connection", "timeout"];

export interface RetryConfig {
  maxAttempts?: number; // default 3
  perAttemptMs: number; // timeout of one attempt
  totalBudgetMs: number; // all attempts + waits together
  minAttemptMs?: number; // do not start another attempt with less time than this
  backoffMs?: number[]; // wait before attempt 2, 3 ...
  jitterMs?: number; // random extra wait 0..jitterMs
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
  onRetry?: (info: { attempt: number; error_type: string; delay_ms: number }) => void;
}

export const DEFAULT_BACKOFF_MS = [1_000, 3_000];

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface RetryOutcome<T> {
  value?: T;
  error?: unknown;
  attempts: number;
  exhausted: boolean; // true => failed on a transient error after more than one attempt
}

// Runs attempt(timeoutMs, attemptNo) until success, a non-retryable error, the attempt limit
// or the time budget. Never throws: the caller decides how to report the outcome.
export async function runWithRetry<T>(
  attempt: (timeoutMs: number, attemptNo: number) => Promise<T>,
  errorTypeOf: (e: unknown) => string | null,
  cfg: RetryConfig,
): Promise<RetryOutcome<T>> {
  const max = Math.max(1, cfg.maxAttempts ?? 3);
  const now = cfg.now ?? (() => Date.now());
  const sleep = cfg.sleep ?? realSleep;
  const random = cfg.random ?? Math.random;
  const backoff = cfg.backoffMs ?? DEFAULT_BACKOFF_MS;
  const jitter = cfg.jitterMs ?? 400;
  const minAttempt = cfg.minAttemptMs ?? 0;
  const start = now();

  let attempts = 0;
  for (;;) {
    const remaining = cfg.totalBudgetMs - (now() - start);
    const timeoutMs = Math.max(1, Math.min(cfg.perAttemptMs, remaining));
    attempts++;
    try {
      return { value: await attempt(timeoutMs, attempts), attempts, exhausted: false };
    } catch (e) {
      const t = errorTypeOf(e);
      if (!t || !RETRYABLE_TYPES.includes(t)) return { error: e, attempts, exhausted: false };
      if (attempts >= max) return { error: e, attempts, exhausted: attempts > 1 };
      const base = backoff[Math.min(attempts - 1, backoff.length - 1)] ?? 0;
      const delay = base + Math.floor(random() * jitter);
      const left = cfg.totalBudgetMs - (now() - start) - delay;
      if (left < minAttempt) return { error: e, attempts, exhausted: attempts > 1 };
      cfg.onRetry?.({ attempt: attempts, error_type: t, delay_ms: delay });
      await sleep(delay);
    }
  }
}

export const logRetry = (fn: string) => (info: { attempt: number; error_type: string; delay_ms: number }) =>
  console.log(JSON.stringify({ event: "gemini_retry", function: fn, ...info }));
