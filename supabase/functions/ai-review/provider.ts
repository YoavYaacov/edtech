// Provider-agnostic contract. The handler knows ONLY this; a new provider = a new adapter returning the same ReviewResult.
import type { ReviewPayload } from "./context.ts";
import type { ReviewResult } from "./schema.ts";

export interface ReviewProvider {
  provider: string; // stored in ai_runs.provider
  model: string;    // stored in ai_runs.model
  reviewAnswer(input: ReviewPayload): Promise<ReviewResult>; // validated, or throws AiReviewError
}
