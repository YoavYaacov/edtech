import { describe, expect, it } from 'vitest';
import { activityStats } from '../activityStats';

describe('activityStats (M15 counters for the teacher)', () => {
  const act = { first_opened_at: '2026-12-20T10:00:00Z', active_seconds: 300, paste_count: 1, pasted_chars: 200, max_paste_chars: 200 };
  it('minutes from first opening to this attempt, active minutes, pastes; a big paste is flagged', () => {
    expect(activityStats(act, { submitted_at: '2026-12-20T10:12:00Z', content: 'x'.repeat(220), attempt_number: 1 })).toEqual({
      span: 12, active: 5, pastes: 1, pastedChars: 200, maxPaste: 200, answerChars: 220, earlier: false, bigPaste: true });
  });
  it('no row => null; odd values are safe; later attempts are marked', () => {
    expect(activityStats(null, {})).toBe(null);
    const s = activityStats({ ...act, first_opened_at: null, active_seconds: 0, max_paste_chars: 10 }, { submitted_at: null, content: 'abcdefghij', attempt_number: 2 });
    expect(s.span).toBe(null);
    expect(s.active).toBe(null);
    expect(s.earlier).toBe(true);
    expect(s.bigPaste).toBe(false);
  });
});
