import { useEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MarkdownField from '../MarkdownField';

vi.mock('../math/MathPanel', () => ({ default: () => <div data-testid="panel" /> }));

function Harness({ initial = '', later }) {
  const [v, setV] = useState(initial);
  useEffect(() => { if (later !== undefined) setTimeout(() => setV(later), 0); }, [later]);
  return <MarkdownField previewFirst label="שדה" value={v} onChange={(e) => setV(e.target.value)} />;
}

describe('MarkdownField previewFirst (editing screens open on the rendered text)', () => {
  it('a field with content opens as preview, not as the source', () => {
    render(<Harness initial={'**שלום** עולם'} />);
    expect(screen.getByTestId('md-preview').innerHTML).toContain('<strong>שלום</strong>');
    expect(screen.queryByRole('textbox', { name: 'שדה' })).toBeNull();
  });

  it('an empty field opens for writing', () => {
    render(<Harness initial="" />);
    expect(screen.getByRole('textbox', { name: 'שדה' })).toBeTruthy();
    expect(screen.queryByTestId('md-preview')).toBeNull();
  });

  it('content that loads after mount also opens as preview', async () => {
    render(<Harness initial="" later="טקסט שנטען" />);
    await waitFor(() => expect(screen.getByTestId('md-preview').textContent).toContain('טקסט שנטען'));
  });

  it('clicking the preview switches to editing with the caret at the end', async () => {
    render(<Harness initial="abc" />);
    await userEvent.click(screen.getByTestId('md-preview'));
    const box = await screen.findByRole('textbox', { name: 'שדה' });
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(box.selectionStart).toBe(3);
  });

  it('the edit / preview switch still works both ways', async () => {
    render(<Harness initial="abc" />);
    await userEvent.click(screen.getByRole('button', { name: 'עריכה' }));
    expect(screen.getByRole('textbox', { name: 'שדה' })).toBeTruthy();
    await userEvent.type(screen.getByRole('textbox', { name: 'שדה' }), 'd');
    expect(screen.queryByTestId('md-preview')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'תצוגה מקדימה' }));
    expect(screen.getByTestId('md-preview').textContent).toContain('abcd');
  });
});
