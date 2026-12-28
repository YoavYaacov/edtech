import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AiSignalsChip, AiSummaryChip, AnswerReplay } from '../AiSignals';

const result = { level: 'high', families: ['process', 'style', 'time'], points: 5,
  reasons: [{ family: 'process', strength: 2, text: 'הדבקה אחת מבחוץ של 140 תווים' }, { family: 'style', strength: 1, text: 'הערות הסבר באנגלית בתוך הקוד' }],
  legit: ['הדבקה מהשאלה עצמה: 30 תווים, לא נספרת'] };

describe('AiSignals UI (M18)', () => {
  it('the chip shows the level and count; a click opens reasons, what looks fine and the counters', () => {
    render(<AiSignalsChip result={result} activity={{ typed_chars: 3, q_paste_chars: 30, app_paste_chars: 0, ext_pasted_chars: 140 }} />);
    const chip = screen.getByTestId('ai-signals-chip');
    expect(chip).toHaveAttribute('aria-label', 'סימני העתקה: גבוהה · 2');
    expect(chip.textContent).toBe('2'); // icon + level bars + count, no words
    expect(screen.queryByTestId('ai-signals-panel')).toBeNull();
    fireEvent.click(screen.getByTestId('ai-signals-chip'));
    const panel = screen.getByTestId('ai-signals-panel');
    expect(panel.textContent).toContain('הדבקה אחת מבחוץ');
    expect(panel.textContent).toContain('הדבקה מהשאלה עצמה');
    expect(screen.getByRole('img', { name: 'תווים שהודבקו מהשאלה' }).textContent).toBe('30');
    expect(screen.getByRole('img', { name: 'תווים שהודבקו מבחוץ' }).textContent).toBe('140');
    expect(screen.getByRole('img', { name: 'הדבקה' })).toBeTruthy(); // family shown as an icon with a name
  });

  it('nothing to show without a result; the summary chip names the level', () => {
    const { container } = render(<AiSignalsChip result={null} />);
    expect(container.textContent).toBe('');
    render(<AiSummaryChip summary={{ level: 'medium', count: 1, total: 3, withSigns: 2 }} />);
    expect(screen.getByTestId('ai-summary')).toHaveAttribute('aria-label', 'סימני העתקה במטלה: בינונית · ב־2 מתוך 3 תשובות');
    expect(screen.getByTestId('ai-summary').textContent).toBe('2/3');
  });

  it('the replay steps from the starter code through the snapshots to the submission', () => {
    const snaps = [{ taken_at: '2026-12-28T10:00:00Z', content: 'int a;' }, { taken_at: '2026-12-28T10:01:00Z', content: 'int a;\nint b;' }];
    render(<AnswerReplay snapshots={snaps} starter="" final={'int a;\nint b;\nreturn a+b;'} isCode={false} />);
    expect(screen.getByTestId('replay').textContent).toContain('4/4');
    fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } });
    expect(screen.getByTestId('replay').textContent).toContain('2/4');
    expect(screen.getByLabelText('נוספו 5 תווים').textContent).toBe('+5');
  });

  it('no signs: a green shield (named for screen readers), and what was not checked is listed; the panel animates out', () => {
    vi.useFakeTimers();
    render(<AiSummaryChip summary={{ level: 'low', count: 4, total: 4, withSigns: 0 }} />);
    expect(screen.getByTestId('ai-summary')).toHaveAttribute('aria-label', 'אין סימני העתקה במטלה');
    expect(screen.getByTestId('ai-summary')).toHaveAttribute('data-tone', 'mint');
    render(<AiSignalsChip result={{ level: 'low', reasons: [], legit: [], notes: ['נכתבה לפני עדכון הזיהוי'] }} activity={null} />);
    const chip = screen.getByTestId('ai-signals-chip');
    expect(chip).toHaveAttribute('aria-label', 'אין סימני העתקה');
    expect(chip.textContent).toBe('');
    fireEvent.click(chip);
    expect(screen.getByTestId('ai-signals-panel').textContent).toContain('נכתבה לפני עדכון הזיהוי');
    expect(screen.getByRole('img', { name: 'לא נבדק' })).toBeTruthy();
    fireEvent.click(chip);
    expect(screen.getByTestId('ai-signals-panel')).toHaveAttribute('data-state', 'closing');
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.queryByTestId('ai-signals-panel')).toBeNull();
    vi.useRealTimers();
  });

  it('no snapshots yet: a short note', () => {
    render(<AnswerReplay snapshots={[]} starter="x" final="x" isCode={false} />);
    expect(screen.getByTestId('replay-empty')).toBeTruthy();
  });
});
