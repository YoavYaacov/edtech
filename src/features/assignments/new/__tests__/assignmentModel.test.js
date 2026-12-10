import { describe, expect, it } from 'vitest';
import { KINDS, reconcile, settingsFor, toColumns, validateSettings } from '../assignmentModel';

describe('assignment model', () => {
  it('every kind default is valid', () => {
    for (const k of KINDS) expect(validateSettings(settingsFor(k))).toEqual([]);
  });
  it('mirrors the DB constraint: no after_submission visibility without a required submission', () => {
    const s = { ...settingsFor('submission'), submission_required: false };
    expect(validateSettings(s)).toContain('needs_submission');
    expect(validateSettings(reconcile(s))).toEqual([]);
    expect(reconcile(s).answer_visibility).toBe('after_question_done');
  });
  it('a reveal date needs a visibility other than never', () => {
    const s = { ...settingsFor('guided'), answer_visibility: 'never', answer_reveal_at: '2026-12-20T10:00' };
    expect(validateSettings(s)).toContain('answer_date_never');
  });
  it('rejects unknown values', () => {
    expect(validateSettings({ ...settingsFor('free'), tracking_level: 'x', response_mode: 'y' })).toEqual(['response_mode', 'tracking_level']);
  });
  it('toColumns returns all axes together, dates as ISO or null, staged hints only when hints are enabled', () => {
    const c = toColumns({ ...settingsFor('guided'), hints_enabled: false, hints_staged: true, solution_reveal_at: '2026-12-20T10:00' });
    expect(c.hints_staged).toBe(false);
    expect(c.answer_reveal_at).toBeNull();
    expect(c.solution_reveal_at).toMatch(/^2026-12-20T/);
    expect(Object.keys(c)).toHaveLength(10);
    expect(Object.values(toColumns(settingsFor('free'))).every((v) => v !== undefined)).toBe(true);
  });
});
