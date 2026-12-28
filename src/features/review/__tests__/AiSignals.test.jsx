import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AiSignalsChip, AiSummaryChip, AnswerReplay } from '../AiSignals';

const result = { level: 'high', families: ['process', 'style', 'time'], points: 5,
  reasons: [{ family: 'process', strength: 2, text: 'הדבקה אחת מבחוץ של 140 תווים' }, { family: 'style', strength: 1, text: 'הערות הסבר באנגלית בתוך הקוד' }],
  legit: ['הדבקה מהשאלה עצמה: 30 תווים, לא נספרת'] };

describe('AiSignals UI (M18)', () => {
  it('the chip shows the level and count; a click opens reasons, what looks fine and the counters', () => {
    render(<AiSignalsChip result={result} activity={{ typed_chars: 3, q_paste_chars: 30, app_paste_chars: 0, ext_pasted_chars: 140 }} />);
    expect(screen.getByTestId('ai-signals-chip').textContent).toContain('גבוהה · 2');
    expect(screen.queryByTestId('ai-signals-panel')).toBeNull();
    fireEvent.click(screen.getByTestId('ai-signals-chip'));
    const panel = screen.getByTestId('ai-signals-panel');
    expect(panel.textContent).toContain('הדבקה אחת מבחוץ');
    expect(panel.textContent).toContain('נראה תקין');
    expect(panel.textContent).toContain('מהשאלה 30');
    expect(panel.textContent).toContain('מבחוץ 140');
  });

  it('nothing to show without a result; the summary chip names the level', () => {
    const { container } = render(<AiSignalsChip result={null} />);
    expect(container.textContent).toBe('');
    render(<AiSummaryChip summary={{ level: 'medium', count: 1, total: 3, withSigns: 2 }} />);
    expect(screen.getByTestId('ai-summary').textContent).toContain('בינונית · 2 מתוך 3 תשובות');
  });

  it('the replay steps from the starter code through the snapshots to the submission', () => {
    const snaps = [{ taken_at: '2026-12-28T10:00:00Z', content: 'int a;' }, { taken_at: '2026-12-28T10:01:00Z', content: 'int a;\nint b;' }];
    render(<AnswerReplay snapshots={snaps} starter="" final={'int a;\nint b;\nreturn a+b;'} isCode={false} />);
    expect(screen.getByTestId('replay').textContent).toContain('שלב 4 מתוך 4');
    fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } });
    expect(screen.getByTestId('replay').textContent).toContain('שלב 2 מתוך 4');
    expect(screen.getByTestId('replay').textContent).toContain('+5 תווים');
  });

  it('no signs: the chips say so in words, and what was not checked is listed', () => {
    render(<AiSummaryChip summary={{ level: 'low', count: 4, total: 4, withSigns: 0 }} />);
    expect(screen.getByTestId('ai-summary').textContent).toContain('אין סימני AI במטלה');
    render(<AiSignalsChip result={{ level: 'low', reasons: [], legit: [], notes: ['נכתבה לפני עדכון הזיהוי'] }} activity={null} />);
    expect(screen.getByTestId('ai-signals-chip').textContent).toContain('אין סימני AI');
    fireEvent.click(screen.getByTestId('ai-signals-chip'));
    expect(screen.getByTestId('ai-signals-panel').textContent).toContain('לא נבדק');
  });

  it('no snapshots yet: a short note', () => {
    render(<AnswerReplay snapshots={[]} starter="x" final="x" isCode={false} />);
    expect(screen.getByTestId('replay-empty')).toBeTruthy();
  });
});
