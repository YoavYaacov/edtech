import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import BoardView from '../BoardView';

const cam = { x: 0, y: 0, z: 1 };
const text = (md) => [{ id: 't1', z: 1, v: { k: 'm', c: '#1f2937', s: 26, b: [10, 10, 300], md } }];

// What the teacher typed in the text box is what the board shows once the box closes (Yoav, 1.1.2027).
describe('text on the board', () => {
  it('every Enter is a new line, not a space', () => {
    const { container } = render(<BoardView objs={text('שורה ראשונה\nשורה שנייה')} cam={cam} />);
    expect(container.querySelectorAll('br').length).toBe(1);
  });
  it('English text reads and sits left to right, Hebrew right to left', () => {
    const { container, rerender } = render(<BoardView objs={text('hello')} cam={cam} />);
    expect(container.querySelector('[dir]').getAttribute('dir')).toBe('ltr');
    rerender(<BoardView objs={text('שלום')} cam={cam} />);
    expect(container.querySelector('[dir]').getAttribute('dir')).toBe('rtl');
  });
});
