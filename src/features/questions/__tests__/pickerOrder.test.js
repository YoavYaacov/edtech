import { describe, expect, it, vi } from 'vitest';
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../aiVariantClient', () => ({ requestAiVariant: vi.fn() }));
import { DIFFICULTY_ORDER, planDifficultyPage } from '../questionsApi';

const counts = (b, i, a, g, x = 0) => DIFFICULTY_ORDER.map((difficulty, k) => ({ difficulty, count: [b, i, a, g, x][k] }));

describe('planDifficultyPage (easiest first, server-paged)', () => {
  it('keeps the level order, not the alphabet', () => {
    expect(DIFFICULTY_ORDER).toEqual(['basic', 'intermediate', 'advanced', 'bagrut', 'bagrut_exam']);
  });
  it('first page inside one level', () => {
    expect(planDifficultyPage(counts(30, 5, 5, 5), 0, 20)).toEqual([{ difficulty: 'basic', from: 0, to: 19 }]);
  });
  it('a page that crosses from one level into the next', () => {
    expect(planDifficultyPage(counts(25, 5, 5, 5), 20, 20)).toEqual([
      { difficulty: 'basic', from: 20, to: 24 }, { difficulty: 'intermediate', from: 0, to: 4 }, { difficulty: 'advanced', from: 0, to: 4 }, { difficulty: 'bagrut', from: 0, to: 4 }]);
  });
  it('skips empty levels and stops at the end', () => {
    expect(planDifficultyPage(counts(0, 3, 0, 2), 0, 20)).toEqual([{ difficulty: 'intermediate', from: 0, to: 2 }, { difficulty: 'bagrut', from: 0, to: 1 }]);
    expect(planDifficultyPage(counts(2, 2, 0, 0), 4, 20)).toEqual([]);
  });
  it('real bagrut questions come last, after bagrut-level', () => {
    expect(planDifficultyPage(counts(0, 0, 0, 2, 3), 0, 20)).toEqual([{ difficulty: 'bagrut', from: 0, to: 1 }, { difficulty: 'bagrut_exam', from: 0, to: 2 }]);
  });
  it('an offset deep into a later level', () => {
    expect(planDifficultyPage(counts(10, 10, 30, 0), 35, 20)).toEqual([{ difficulty: 'advanced', from: 15, to: 29 }]);
  });
});
