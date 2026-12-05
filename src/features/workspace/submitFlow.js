// Submits several questions one by one. SAFETY RULE: a question is submitted only after its latest text is confirmed
// saved on the server (submit_answer submits what the server holds). If the save-before-submit did not succeed
// (flush() === false) that question is NOT submitted and is reported as failed, so a student never "submits" an older
// draft while newer text sits unsaved on the screen.
// flush: (id) => Promise<boolean|undefined>   (undefined = nothing registered for this question: nothing pending)
// submit: (id) => Promise<{ data, error }>    onSubmitted: (id) => void
export async function submitQuestions(ids, { flush, submit, onSubmitted }) {
  const failedIds = [];
  for (const id of ids) {
    const saved = await flush(id);
    if (saved === false) { failedIds.push(id); continue; }
    const { data: res, error } = await submit(id);
    // already_submitted (a retry after a partial failure) is a success, not an error.
    if (error || (!res?.ok && res?.reason !== 'already_submitted')) { failedIds.push(id); continue; }
    onSubmitted(id);
  }
  return failedIds;
}
