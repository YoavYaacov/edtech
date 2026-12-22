// Turns the raw M15 counters into what the teacher sees. Numbers only; null when nothing was recorded.
const mins = (ms) => Math.max(0, Math.round(ms / 60000));

export function activityStats(activity, submission) {
  if (!activity) return null;
  const opened = activity.first_opened_at ? Date.parse(activity.first_opened_at) : NaN;
  const submitted = submission?.submitted_at ? Date.parse(submission.submitted_at) : NaN;
  const span = Number.isFinite(opened) && Number.isFinite(submitted) && submitted >= opened ? mins(submitted - opened) : null;
  const active = activity.active_seconds > 0 ? mins(activity.active_seconds * 1000) : null;
  return {
    span, active,
    pastes: Math.max(0, activity.paste_count ?? 0),
    pastedChars: Math.max(0, activity.pasted_chars ?? 0),
    maxPaste: Math.max(0, activity.max_paste_chars ?? 0),
    answerChars: (submission?.content ?? '').length,
    earlier: (submission?.attempt_number ?? 1) > 1,
    // most of the answer arrived in one paste
    bigPaste: (activity.max_paste_chars ?? 0) >= 20 && (activity.max_paste_chars ?? 0) >= 0.6 * Math.max(1, (submission?.content ?? '').length),
  };
}
