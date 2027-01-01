import { describe, expect, it, vi, beforeAll } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const pushed = [];
vi.mock('../../liveApi', () => ({
  fetchBoard: vi.fn(async () => ({ data: { ok: true, rev: 0, objects: [{ id: '_bg', z: -2, v: { k: 'bg', v: 'grid' } }] }, error: null })),
  pushBoard: vi.fn(async (itemId, ops) => { pushed.push(JSON.parse(JSON.stringify(ops))); return { data: { ok: true, rev: pushed.length }, error: null }; }),
  signBoardImages: vi.fn(async () => ({ data: {}, error: null })),
  uploadBoardImage: vi.fn(),
  makeBoardImage: vi.fn(),
}));

// The real formula field is MathLive; this stand-in finishes on Enter the way it does, and then reports one more change,
// as the field can while it closes (that late change crashed the screen, 1.1).
vi.mock('../BoardFormulaInput', () => ({
  default: ({ initialLatex, onChange, onDone }) => (
    <input aria-label="נוסחה (F)" defaultValue={initialLatex} onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') { onDone(); onChange(`${e.target.value}+1`); } }} />
  ),
}));

import TeacherBoard from '../TeacherBoard';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };
});

const ptr = (el, type, x, y, extra = {}) => fireEvent[type](el, { pointerId: 1, clientX: x, clientY: y, button: 0, pointerType: 'mouse', ...extra });

describe('TeacherBoard', () => {
  it('a pen stroke is sent as one put with its points, and undo deletes it', async () => {
    pushed.length = 0;
    const flushRef = { current: null };
    render(<TeacherBoard item={{ id: 'b1', kind: 'board', rev: 0 }} lessonId="L" classId="k1" ended={false} limiter={{ next: 0, spacing: 0 }} onSave={() => {}} flushRef={flushRef} />);
    const board = await screen.findByRole('application');
    ptr(board, 'pointerDown', 10, 10);
    ptr(board, 'pointerMove', 30, 12);
    ptr(board, 'pointerMove', 60, 20);
    ptr(board, 'pointerUp', 60, 20);
    await act(async () => { await flushRef.current(); });
    const ops = pushed.flat();
    const put = ops.find((o) => o.o === 'put' && o.v.k === 's');
    expect(put).toBeTruthy();
    const points = [...put.v.p, ...ops.filter((o) => o.o === 'pts' && o.id === put.id).flatMap((o) => o.p)];
    expect(points).toEqual([10, 10, 30, 12, 60, 20]);
    fireEvent.click(screen.getByRole('button', { name: /ביטול \(Ctrl\+Z\)/ }));
    await act(async () => { await flushRef.current(); });
    expect(pushed.flat().some((o) => o.o === 'del' && o.id === put.id)).toBe(true);
  });

  it('a rectangle is sent only when the drag ends', async () => {
    pushed.length = 0;
    const flushRef = { current: null };
    render(<TeacherBoard item={{ id: 'b2', kind: 'board', rev: 0 }} lessonId="L" classId="k1" ended={false} limiter={{ next: 0, spacing: 0 }} onSave={() => {}} flushRef={flushRef} />);
    const board = await screen.findByRole('application');
    fireEvent.click(screen.getByRole('button', { name: 'צורות' }));
    fireEvent.click(screen.getByRole('button', { name: 'מלבן (R)' }));
    ptr(board, 'pointerDown', 100, 100);
    ptr(board, 'pointerMove', 150, 140);
    await act(async () => { await flushRef.current(); });
    expect(pushed.flat().some((o) => o.v?.k === 'r')).toBe(false);
    ptr(board, 'pointerUp', 200, 180);
    await act(async () => { await flushRef.current(); });
    const rect = pushed.flat().find((o) => o.v?.k === 'r');
    expect(rect.v.b).toEqual([100, 100, 100, 80]);
  });

  it('an ended lesson shows no tools and sends nothing', async () => {
    pushed.length = 0;
    render(<TeacherBoard item={{ id: 'b3', kind: 'board', rev: 0 }} lessonId="L" classId="k1" ended limiter={{ next: 0, spacing: 0 }} onSave={() => {}} flushRef={{ current: null }} />);
    const board = await screen.findByRole('application');
    expect(screen.queryByRole('toolbar')).toBeNull();
    ptr(board, 'pointerDown', 10, 10);
    ptr(board, 'pointerMove', 50, 50);
    ptr(board, 'pointerUp', 50, 50);
    await waitFor(() => expect(pushed).toHaveLength(0));
  });

  const mount = async (id) => {
    pushed.length = 0;
    const flushRef = { current: null };
    render(<TeacherBoard item={{ id, kind: 'board', rev: 0 }} lessonId="L" classId="k1" ended={false} limiter={{ next: 0, spacing: 0 }} onSave={() => {}} flushRef={flushRef} />);
    const board = await screen.findByRole('application');
    return { board, flush: () => act(async () => { await flushRef.current(); }) };
  };

  it('the pen opens its own palette; the width is kept on the screen, so after zooming in it writes finer', async () => {
    const { board, flush } = await mount('b4');
    fireEvent.click(screen.getByRole('button', { name: 'טוש (P)' }));      // already the tool: opens its palette
    fireEvent.click(screen.getByRole('button', { name: 'כחול' }));
    fireEvent.click(screen.getByRole('button', { name: 'עובי 6' }));
    fireEvent.click(screen.getByRole('button', { name: 'הגדלה' }));        // zoom 125%
    ptr(board, 'pointerDown', 10, 10);
    ptr(board, 'pointerMove', 40, 10);
    ptr(board, 'pointerUp', 40, 10);
    await flush();
    const put = pushed.flat().find((o) => o.o === 'put' && o.v.k === 's');
    expect(put.v.c).toBe('#2563eb');
    expect(put.v.w).toBe(4.8);
  });

  it('the marker is half see-through, with its own colours and widths', async () => {
    const { board, flush } = await mount('b5');
    fireEvent.click(screen.getByRole('button', { name: 'מרקר (M)' }));
    expect(screen.getByRole('button', { name: 'עובי 48' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ורוד' }));
    ptr(board, 'pointerDown', 10, 10);
    ptr(board, 'pointerMove', 40, 10);
    ptr(board, 'pointerUp', 40, 10);
    await flush();
    const put = pushed.flat().find((o) => o.o === 'put' && o.v.k === 's');
    expect(put.v).toMatchObject({ h: 1, c: '#f9a8d4', w: 16 });
  });

  it('the partial eraser cuts a stroke in two; undo brings it back whole', async () => {
    const { board, flush } = await mount('b6');
    ptr(board, 'pointerDown', 0, 50);
    ptr(board, 'pointerMove', 100, 50);
    ptr(board, 'pointerUp', 100, 50);
    await flush();
    const stroke = pushed.flat().find((o) => o.o === 'put' && o.v.k === 's');
    pushed.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'מחק (E)' }));
    ptr(board, 'pointerDown', 50, 50);
    ptr(board, 'pointerUp', 50, 50);
    await flush();
    const ops = pushed.flat();
    expect(ops.some((o) => o.o === 'del' && o.id === stroke.id)).toBe(true);
    expect(ops.filter((o) => o.o === 'put' && o.v.k === 's')).toHaveLength(2);
    pushed.length = 0;
    fireEvent.click(screen.getByRole('button', { name: /ביטול \(Ctrl\+Z\)/ }));
    await flush();
    const back = pushed.flat();
    expect(back.find((o) => o.o === 'put' && o.id === stroke.id)).toBeTruthy();
    expect(back.filter((o) => o.o === 'del')).toHaveLength(2);
  });

  it('the whole-object eraser removes the stroke it touches', async () => {
    const { board, flush } = await mount('b7');
    ptr(board, 'pointerDown', 0, 50);
    ptr(board, 'pointerMove', 100, 50);
    ptr(board, 'pointerUp', 100, 50);
    await flush();
    const stroke = pushed.flat().find((o) => o.o === 'put' && o.v.k === 's');
    pushed.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'מחק (E)' }));
    fireEvent.click(screen.getByRole('button', { name: 'מחיקת אובייקט שלם' }));
    ptr(board, 'pointerDown', 80, 52);
    ptr(board, 'pointerUp', 80, 52);
    await flush();
    expect(pushed.flat()).toEqual([{ o: 'del', id: stroke.id }]);
  });

  it('text box: Shift+Enter is a new line and Enter finishes, like Miro (Yoav, 1.1)', async () => {
    const { board, flush } = await mount('b8');
    fireEvent.click(screen.getByRole('button', { name: 'טקסט (T)' }));
    ptr(board, 'pointerDown', 300, 100);
    ptr(board, 'pointerUp', 300, 100);
    const box = await screen.findByRole('textbox', { name: 'טקסט (T)' });
    fireEvent.change(box, { target: { value: 'שורה' } });
    expect(fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })).toBe(true);   // not prevented: the textarea adds the line
    expect(screen.getByRole('textbox', { name: 'טקסט (T)' })).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Enter' });
    await flush();
    expect(screen.queryByRole('textbox', { name: 'טקסט (T)' })).toBeNull();
  });

  it('text is typed straight on the board, in a box at the click, and stays when the box is left', async () => {
    const { board, flush } = await mount('b8');
    fireEvent.click(screen.getByRole('button', { name: 'טקסט (T)' }));
    ptr(board, 'pointerDown', 300, 100);
    ptr(board, 'pointerUp', 300, 100);
    const box = await screen.findByRole('textbox', { name: 'טקסט (T)' });
    fireEvent.change(box, { target: { value: 'נתונה הפונקציה $f(x)=x^2$' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    await flush();
    const put = pushed.flat().filter((o) => o.o === 'put' && o.v.k === 'm').at(-1);
    expect(put.v.md).toBe('נתונה הפונקציה $f(x)=x^2$');
    expect(put.v.b[0] + put.v.b[2]).toBe(300);            // Hebrew ends where the teacher clicked
    expect(screen.queryByRole('textbox', { name: 'טקסט (T)' })).toBeNull();
  });

  it('Enter finishes a formula, and a change that arrives after it closed neither crashes nor reopens it', async () => {
    const { board, flush } = await mount('b9');
    fireEvent.click(screen.getByRole('button', { name: 'נוסחה (F)' }));
    ptr(board, 'pointerDown', 200, 200);
    ptr(board, 'pointerUp', 200, 200);
    const field = await screen.findByRole('textbox', { name: 'נוסחה (F)' });
    fireEvent.change(field, { target: { value: 'x^2' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await flush();
    expect(screen.queryByRole('textbox', { name: 'נוסחה (F)' })).toBeNull();
    expect(screen.getByRole('application')).toBeTruthy();
    const put = pushed.flat().filter((o) => o.o === 'put' && o.v.k === 'f').at(-1);
    expect(put.v.tex).toBe('x^2');
  });

  it('a parallelogram from the shapes menu; with the select tool one of its corners is dragged to a new place, and undo brings it back', async () => {
    const { board, flush } = await mount('b10');
    fireEvent.click(screen.getByRole('button', { name: 'צורות' }));
    fireEvent.click(screen.getByRole('button', { name: 'מקבילית' }));
    ptr(board, 'pointerDown', 100, 100);
    ptr(board, 'pointerMove', 180, 140);
    ptr(board, 'pointerUp', 200, 140);
    await flush();
    const made = pushed.flat().find((o) => o.o === 'put' && o.v.k === 'g');
    expect(made.v.q).toEqual([125, 100, 200, 100, 175, 140, 100, 140]);
    fireEvent.click(screen.getByRole('button', { name: 'בחירה והזזה (V)' }));
    ptr(board, 'pointerDown', 160, 100);            // on the top edge: selects it
    ptr(board, 'pointerUp', 160, 100);
    ptr(board, 'pointerDown', 125, 100);            // its top-left corner
    ptr(board, 'pointerMove', 110, 80);
    ptr(board, 'pointerUp', 110, 80);
    await flush();
    const moved = pushed.flat().filter((o) => o.o === 'put' && o.id === made.id).at(-1);
    expect(moved.v.q).toEqual([110, 80, 200, 100, 175, 140, 100, 140]);
    fireEvent.click(screen.getByRole('button', { name: /ביטול \(Ctrl\+Z\)/ }));
    await flush();
    expect(pushed.flat().filter((o) => o.o === 'put' && o.id === made.id).at(-1).v.q).toEqual(made.v.q);
  });

  it('laser: a right-click turns it on and sends the path as "_laser" (not an object, not in undo); another right-click goes back to the pen and turns it off', async () => {
    const { board, flush } = await mount('b11');
    fireEvent.contextMenu(board, { clientX: 40, clientY: 40 });
    expect(screen.getByRole('button', { name: 'לייזר (קליק ימני)' }).getAttribute('aria-pressed')).toBe('true');
    ptr(board, 'pointerMove', 60, 50);
    await new Promise((r) => { setTimeout(r, 20); });
    ptr(board, 'pointerMove', 90, 70);
    ptr(board, 'pointerDown', 90, 70);            // a left click while pointing draws nothing
    ptr(board, 'pointerUp', 90, 70);
    await flush();
    const ops = pushed.flat();
    expect(ops.some((o) => o.v?.k === 's')).toBe(false);
    const laser = ops.filter((o) => o.id === '_laser').at(-1);
    expect(laser.v.on).toBe(true);
    expect(laser.v.p.at(-1).slice(0, 2)).toEqual([90, 70]);
    expect(laser.v.p.at(-1)[2]).toBe(0);
    expect(screen.getByRole('button', { name: /ביטול \(Ctrl\+Z\)/ }).disabled).toBe(true);
    fireEvent.contextMenu(board, { clientX: 90, clientY: 70 });
    expect(screen.getByRole('button', { name: 'טוש (P)' }).getAttribute('aria-pressed')).toBe('true');
    await flush();
    expect(pushed.flat().filter((o) => o.id === '_laser').at(-1).v).toEqual({ k: 'L', on: false });
  });

  it('laser: Esc goes back to the tool used before it', async () => {
    const { board } = await mount('b12');
    fireEvent.click(screen.getByRole('button', { name: 'בחירה והזזה (V)' }));
    fireEvent.contextMenu(board, { clientX: 40, clientY: 40 });
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(screen.getByRole('button', { name: 'בחירה והזזה (V)' }).getAttribute('aria-pressed')).toBe('true');
  });
});
