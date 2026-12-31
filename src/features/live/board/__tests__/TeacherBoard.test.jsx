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
});
