import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ClassTopics from '../ClassTopics';

vi.mock('../../content/contentApi', () => ({ setTopicStatus: vi.fn().mockResolvedValue({ error: null }) }));

const topics = [
  { id: 'u1', title: 'יחידה א', parent_id: null },
  { id: 't1', title: 'לולאות', parent_id: 'u1' },
  { id: 't2', title: 'תנאים', parent_id: 'u1' },
];

describe('ClassTopics', () => {
  it('groups are collapsed by default and open on demand', () => {
    render(<ClassTopics classId="c1" topics={topics} statuses={new Map()} onChanged={() => {}} />);
    const toggle = screen.getByRole('button', { name: /יחידה א/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText(/לולאות/)).toBeTruthy();
  });
});
