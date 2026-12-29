import { describe, expect, it } from 'vitest';
import { KINDS, applyKind, reconcile, settingsFor, toColumns, validateSettings } from '../assignmentModel';

describe('assignment model', () => {
  it('every kind default is valid', () => {
    for (const k of KINDS) expect(validateSettings({ ...settingsFor(k), due_at: '2026-12-20T10:00' })).toEqual([]);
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
    expect(Object.keys(c)).toHaveLength(12);
    expect(Object.values(toColumns(settingsFor('free'))).every((v) => v !== undefined)).toBe(true);
  });
  it('approved defaults table', () => {
    const sub = settingsFor('submission'), gd = settingsFor('guided'), fr = settingsFor('free');
    expect([sub.submission_required, gd.submission_required, fr.submission_required]).toEqual([true, false, false]);
    expect([sub.response_mode, gd.response_mode, fr.response_mode]).toEqual(['full_solution', 'progress_only', 'progress_only']);
    expect([sub.tracking_level, gd.tracking_level, fr.tracking_level]).toEqual(['full', 'progress', 'minimal']);
    expect([sub.hints_staged, gd.hints_staged, fr.hints_staged]).toEqual([true, true, false]);
    expect([sub.answer_visibility, gd.answer_visibility, fr.answer_visibility]).toEqual(['after_submission', 'after_solved', 'open']);
    expect([sub.solution_visibility, gd.solution_visibility, fr.solution_visibility]).toEqual(['after_submission', 'after_solved', 'open']);
    expect(sub.allow_late_submission).toBe(true);
  });
  it('a submission assignment requires a due date; the others do not', () => {
    expect(validateSettings(settingsFor('submission'))).toContain('due_required');
    expect(validateSettings(settingsFor('guided'))).toEqual([]);
    expect(validateSettings(settingsFor('free'))).toEqual([]);
  });
  it('switching kind never overwrites what the teacher already changed', () => {
    const cur = { ...settingsFor('submission'), tracking_level: 'minimal', due_at: '2026-12-20T10:00' };
    const next = applyKind(cur, 'guided', new Set(['tracking_level']));
    expect(next.kind).toBe('guided');
    expect(next.tracking_level).toBe('minimal');          // touched: kept
    expect(next.response_mode).toBe('progress_only');     // untouched: new default
    expect(next.due_at).toBe('2026-12-20T10:00');         // dates are never reset
    expect(validateSettings(next)).toEqual([]);
  });
  it('a late policy without a due date is not saved as a restriction', () => {
    expect(toColumns({ ...settingsFor('free'), allow_late_submission: false }).allow_late_submission).toBe(true);
    expect(toColumns({ ...settingsFor('submission'), due_at: '2026-12-20T10:00', allow_late_submission: false }).allow_late_submission).toBe(false);
  });
});

describe('allow_code_run (M20)', () => {
  it('is off by default for every kind and not sent when off', () => {
    for (const k of ['submission', 'guided', 'free']) {
      expect(settingsFor(k).allow_code_run).toBe(false);
      expect('allow_code_run' in toColumns({ ...settingsFor(k), due_at: '2027-01-10T10:00' })).toBe(false);
    }
  });
  it('is sent as true when the teacher turned it on', () => {
    expect(toColumns({ ...settingsFor('free'), allow_code_run: true }).allow_code_run).toBe(true);
  });
});
