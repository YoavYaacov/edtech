import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { DragHandle, arrayMove, useDragSort, usePendingOrder } from '../DragSort';

const ROW = 40;
function List({ initial = ['א', 'ב', 'ג', 'ד'], onMove }) {
  const [items, setItems] = useState(initial);
  const sort = useDragSort((g, from, to) => { onMove?.(g, from, to); setItems((a) => arrayMove(a, from, to)); });
  return (
    <ol>
      {items.map((x, i) => {
        const it = sort.item('', i);
        const ref = (el) => {
          it.ref(el);
          if (el) el.getBoundingClientRect = () => ({ top: i * ROW, bottom: i * ROW + ROW - 4, height: ROW - 4, left: 0, right: 100, width: 100 });
        };
        return (
          <li key={x} ref={ref} style={it.style} data-sort={it['data-sort']} data-testid={`row-${x}`}>
            <DragHandle sort={sort} index={i} count={items.length} label={x} />{x}
          </li>
        );
      })}
    </ol>
  );
}
const texts = () => screen.getAllByRole('listitem').map((li) => li.textContent);
const handle = (x) => screen.getByRole('button', { name: `גרירה לשינוי הסדר: ${x}` });

describe('arrayMove', () => {
  it('moves one element and keeps the rest in order', () => {
    expect(arrayMove([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
    expect(arrayMove([1, 2, 3, 4], 3, 1)).toEqual([1, 4, 2, 3]);
  });
});

describe('useDragSort + DragHandle', () => {
  it('draws no arrow buttons, only a handle per row with a tooltip-style label', () => {
    render(<List />);
    expect(screen.getAllByRole('button')).toHaveLength(4);
    expect(handle('א').getAttribute('aria-roledescription')).toBe('ידית גרירה');
  });

  it.each(['mouse', 'touch'])('dragging with %s moves the row to where it is dropped', (pointerType) => {
    const onMove = vi.fn();
    render(<List onMove={onMove} />);
    const h = handle('א');
    fireEvent.pointerDown(h, { pointerId: 1, pointerType, button: 0, clientY: 18 });
    fireEvent.pointerMove(h, { pointerId: 1, pointerType, clientY: 60 });
    expect(screen.getByTestId('row-א').getAttribute('data-sort')).toBe('lifted');
    expect(screen.getByTestId('row-ב').style.transform).toBe('translateY(-40px)');
    fireEvent.pointerMove(h, { pointerId: 1, pointerType, clientY: 100 });
    fireEvent.pointerUp(h, { pointerId: 1, pointerType, clientY: 100 });
    expect(onMove).toHaveBeenCalledWith('', 0, 2);
    expect(texts()).toEqual(['ב', 'ג', 'א', 'ד']);
    expect(screen.getByTestId('row-א').getAttribute('data-sort')).toBeNull();
  });

  it('a tap without moving, or a cancelled drag, changes nothing', () => {
    const onMove = vi.fn();
    render(<List onMove={onMove} />);
    const h = handle('ב');
    fireEvent.pointerDown(h, { pointerId: 1, pointerType: 'touch', clientY: 58 });
    fireEvent.pointerUp(h, { pointerId: 1, pointerType: 'touch', clientY: 59 });
    fireEvent.pointerDown(h, { pointerId: 2, pointerType: 'touch', clientY: 58 });
    fireEvent.pointerMove(h, { pointerId: 2, pointerType: 'touch', clientY: 140 });
    fireEvent.pointerCancel(h, { pointerId: 2, pointerType: 'touch' });
    expect(onMove).not.toHaveBeenCalled();
    expect(texts()).toEqual(['א', 'ב', 'ג', 'ד']);
  });

  it('moving up works too, and the keyboard moves one step on the focused handle', () => {
    render(<List />);
    const h = handle('ד');
    fireEvent.pointerDown(h, { pointerId: 1, pointerType: 'mouse', button: 0, clientY: 138 });
    fireEvent.pointerMove(h, { pointerId: 1, pointerType: 'mouse', clientY: 50 });
    fireEvent.pointerUp(h, { pointerId: 1, pointerType: 'mouse', clientY: 50 });
    expect(texts()).toEqual(['א', 'ד', 'ב', 'ג']);
    fireEvent.keyDown(handle('ד'), { key: 'ArrowUp' });
    expect(texts()).toEqual(['ד', 'א', 'ב', 'ג']);
    fireEvent.keyDown(handle('ד'), { key: 'ArrowUp' }); // already first
    expect(texts()).toEqual(['ד', 'א', 'ב', 'ג']);
  });
});

describe('usePendingOrder', () => {
  it('shows the new order until the save settles', async () => {
    let done;
    const p = new Promise((r) => { done = r; });
    let api;
    function T({ list }) { api = usePendingOrder(); return <p>{api.apply('', list, (x) => x).join(',')}</p>; }
    const { rerender } = render(<T list={['a', 'b', 'c']} />);
    api.hold('', ['c', 'a', 'b'], p);
    rerender(<T list={['a', 'b', 'c']} />);
    expect(await screen.findByText('c,a,b')).toBeTruthy();
    done();
    expect(await screen.findByText('a,b,c')).toBeTruthy();
  });
});
