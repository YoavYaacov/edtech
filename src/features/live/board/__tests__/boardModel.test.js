import { describe, expect, it } from 'vitest';
import {
  addPoint, applyOps, bboxOf, eraseStroke, eraserPath, isMouseWheel, startsLtr, toBoard, boxFrom, chunkOps, drawable, fitRect, fromList, hits, imagePathOk, inBox, mergeOps, pick, placeImage,
  rescale, sameView, snapLine, strokePath, toWorld, translate, viewOf, zoomAt,
} from '../boardModel';
import { applyMessage, createSender, mergeFetched } from '../../liveSync';

const S = (id, p, z = 1) => ({ o: 'put', id, z, v: { k: 's', c: '#000', w: 4, p } });

describe('applyOps', () => {
  it('puts, adds points, deletes and clears without touching the old map', () => {
    const a = applyOps(new Map(), [S('a', [0, 0]), { o: 'pts', id: 'a', p: [5, 5] }, S('b', [9, 9], 2)]);
    expect(a.get('a').v.p).toEqual([0, 0, 5, 5]);
    const b = applyOps(a, [{ o: 'del', id: 'b' }]);
    expect(a.has('b')).toBe(true);
    expect([...b.keys()]).toEqual(['a']);
    expect(applyOps(b, [{ o: 'clr' }]).size).toBe(0);
  });
  it('ignores points for something that is not a stroke, and junk', () => {
    const a = applyOps(new Map(), [{ o: 'put', id: 'r', z: 1, v: { k: 'r', b: [0, 0, 5, 5] } }, { o: 'pts', id: 'r', p: [1, 1] }, null, { o: 'zz' }]);
    expect(a.get('r').v.p).toBeUndefined();
  });
  it('drawable sorts by z and leaves out the view and background', () => {
    const m = fromList([{ id: '_view', z: -1, v: { k: 'view', b: [0, 0, 1, 1] } }, { id: 'b', z: 3, v: { k: 'r', b: [0, 0, 1, 1] } }, { id: 'a', z: 2, v: { k: 'r', b: [0, 0, 1, 1] } }]);
    expect(drawable(m).map((o) => o.id)).toEqual(['a', 'b']);
  });
});

describe('mergeOps (the send queue)', () => {
  it('a stroke being drawn stays one put with all its points', () => {
    const out = mergeOps([S('a', [0, 0])], [{ o: 'pts', id: 'a', p: [1, 1] }, { o: 'pts', id: 'a', p: [2, 2] }]);
    expect(out).toHaveLength(1);
    expect(out[0].v.p).toEqual([0, 0, 1, 1, 2, 2]);
  });
  it('points of a stroke already sent merge into one pts', () => {
    const out = mergeOps([{ o: 'pts', id: 'a', p: [1, 1] }], [{ o: 'pts', id: 'a', p: [2, 2] }]);
    expect(out).toEqual([{ o: 'pts', id: 'a', p: [1, 1, 2, 2] }]);
  });
  it('a newer put of the same object replaces the waiting one (dragging sends only the last place)', () => {
    const out = mergeOps([{ o: 'put', id: 'r', z: 1, v: { k: 'r', b: [0, 0, 1, 1] } }, { o: 'put', id: 'q', z: 2, v: { k: 'r', b: [1, 1, 1, 1] } }],
      [{ o: 'put', id: 'r', z: 1, v: { k: 'r', b: [5, 5, 1, 1] } }]);
    expect(out.map((x) => x.id)).toEqual(['q', 'r']);
    expect(out[1].v.b[0]).toBe(5);
  });
  it('clr drops everything before it', () => {
    expect(mergeOps([S('a', [0, 0])], [{ o: 'clr' }, S('b', [1, 1])]).map((x) => x.o)).toEqual(['clr', 'put']);
  });
  it('chunks long batches', () => {
    expect(chunkOps(Array.from({ length: 600 }, (_, i) => ({ o: 'del', id: `x${i}` }))).map((c) => c.length)).toEqual([250, 250, 100]);
  });
});

describe('geometry', () => {
  it('hits a stroke near its line only', () => {
    const v = { k: 's', w: 4, p: [0, 0, 100, 0] };
    expect(hits(v, 50, 3, 2)).toBe(true);
    expect(hits(v, 50, 30, 2)).toBe(false);
  });
  it('an empty rectangle is picked on its edge, a filled one inside', () => {
    const empty = { k: 'r', w: 2, b: [0, 0, 100, 100] };
    expect(hits(empty, 50, 50, 4)).toBe(false);
    expect(hits(empty, 1, 50, 4)).toBe(true);
    expect(hits({ ...empty, f: '#eee' }, 50, 50, 4)).toBe(true);
  });
  it('pick returns the topmost', () => {
    const list = [{ id: 'a', v: { k: 'r', f: '#fff', b: [0, 0, 50, 50] } }, { id: 'b', v: { k: 'r', f: '#fff', b: [10, 10, 50, 50] } }];
    expect(pick(list, 20, 20, 2).id).toBe('b');
    expect(pick(list, 200, 200, 2)).toBeNull();
  });
  it('inBox finds what a marquee touches', () => {
    const list = [{ id: 'a', v: { k: 'r', b: [0, 0, 10, 10] } }, { id: 'b', v: { k: 'r', b: [100, 100, 10, 10] } }];
    expect(inBox(list, { x: -5, y: -5, w: 20, h: 20 }).map((o) => o.id)).toEqual(['a']);
  });
  it('translate and rescale every kind', () => {
    expect(translate({ k: 's', p: [0, 0, 10, 10] }, 5, -5).p).toEqual([5, -5, 15, 5]);
    expect(translate({ k: 'l', a: [0, 0, 1, 1] }, 1, 1).a).toEqual([1, 1, 2, 2]);
    expect(translate({ k: 'f', x: 1, y: 2 }, 1, 1)).toMatchObject({ x: 2, y: 3 });
    expect(translate({ k: 'r', b: [0, 0, 4, 4] }, 2, 3).b).toEqual([2, 3, 4, 4]);
    const r = rescale({ k: 'r', b: [0, 0, 10, 10] }, { x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 20, h: 40 });
    expect(r.b).toEqual([0, 0, 20, 40]);
    expect(rescale({ k: 'f', x: 0, y: 0, s: 30 }, { x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 20, h: 20 }).s).toBe(60);
  });
  it('boxFrom works in any direction and keeps a square with Shift', () => {
    expect(boxFrom(10, 10, 0, 0)).toEqual([0, 0, 10, 10]);
    expect(boxFrom(0, 0, 10, 4, true)).toEqual([0, 0, 10, 10]);
  });
  it('snapLine snaps close angles only', () => {
    expect(snapLine(0, 0, 100, 3)).toEqual([0, 0, 100, 0]);
    expect(snapLine(0, 0, 100, 40)).toEqual([0, 0, 100, 40]);
  });
  it('bbox of a formula uses its measured size', () => {
    expect(bboxOf({ k: 'f', x: 5, y: 6, s: 30 }, { w: 80, h: 40 })).toEqual({ x: 5, y: 6, w: 80, h: 40 });
  });
  it('strokePath draws a dot, a line and a smooth curve', () => {
    expect(strokePath([1, 2])).toMatch(/^M1 2/);
    expect(strokePath([0, 0, 10, 0])).toBe('M0 0L10 0');
    expect(strokePath([0, 0, 10, 10, 20, 0])).toMatch(/Q/);
  });
  it('addPoint skips points that barely moved', () => {
    const p = [];
    expect(addPoint(p, 0, 0, 2)).toBe(true);
    expect(addPoint(p, 1, 0, 2)).toBe(false);
    expect(addPoint(p, 3, 0, 2)).toBe(true);
    expect(p).toEqual([0, 0, 3, 0]);
  });
});

describe('camera', () => {
  it('zooms around the pointer: the point under it stays', () => {
    const cam = { x: 0, y: 0, z: 1 };
    const next = zoomAt(cam, 100, 50, 2);
    expect(toWorld(next, 100, 50)).toEqual(toWorld(cam, 100, 50));
  });
  it('fitRect shows the teacher view whole, centred', () => {
    const c = fitRect({ x: 0, y: 0, w: 1000, h: 500 }, { w: 500, h: 500 }, 0);
    expect(c.z).toBe(0.5);
    expect(toWorld(c, 250, 250)).toEqual({ x: 500, y: 250 });
  });
  it('a phone (portrait) still sees the whole teacher view', () => {
    const c = fitRect({ x: 0, y: 0, w: 1200, h: 700 }, { w: 390, h: 600 }, 4);
    const tl = toWorld(c, 4, 0); const br = toWorld(c, 386, 600);
    expect(tl.x).toBeLessThanOrEqual(0.5);
    expect(br.x).toBeGreaterThanOrEqual(1199.5);
  });
  it('viewOf rounds, sameView ignores tiny moves', () => {
    const a = viewOf({ x: 0.4, y: 0, z: 1 }, { w: 800, h: 600 });
    expect(a.b).toEqual([0, 0, 800, 600]);
    expect(sameView(a, viewOf({ x: 2, y: 1, z: 1 }, { w: 800, h: 600 }))).toBe(true);
    expect(sameView(a, viewOf({ x: 60, y: 0, z: 1 }, { w: 800, h: 600 }))).toBe(false);
  });
  it('placeImage keeps the proportions inside the view', () => {
    const [x, y, w, h] = placeImage(2000, 1000, { x: 0, y: 0, w: 1000, h: 800 });
    expect(w / h).toBeCloseTo(2);
    expect(w).toBeLessThanOrEqual(600);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
  });
  it('an image path must belong to the class', () => {
    const ok = 'k1/00000000-0000-4000-8000-000000000004/00000000-0000-4000-8000-0000000000a1.webp';
    expect(imagePathOk(ok, 'k1')).toBe(true);
    expect(imagePathOk(ok, 'k2')).toBe(false);
    expect(imagePathOk('k1/../x.webp', 'k1')).toBe(false);
    expect(imagePathOk('https://evil.example/x.webp', 'k1')).toBe(false);
  });
});

describe('board messages (students)', () => {
  const base = () => ({
    ok: true, lesson: { id: 'L', seq: 5 }, items: [{ id: 'b1', kind: 'board', rev: 3 }],
    boards: { b1: { rev: 3, objs: fromList([{ id: 'a', z: 1, v: { k: 's', p: [0, 0] } }]) } },
  });
  it('applies ops to the rev it was made for', () => {
    const { state, refetch, refetchBoard } = applyMessage(base(), { t: 'board', l: 'L', s: 6, i: 'b1', r: 4, b: 3, ops: [{ o: 'pts', id: 'a', p: [1, 1] }] });
    expect(refetch).toBe(false);
    expect(refetchBoard).toBeUndefined();
    expect(state.boards.b1.rev).toBe(4);
    expect(state.boards.b1.objs.get('a').v.p).toEqual([0, 0, 1, 1]);
    expect(state.items[0].rev).toBe(4);
  });
  it('another rev: read the page again', () => {
    expect(applyMessage(base(), { t: 'board', l: 'L', s: 6, i: 'b1', r: 9, b: 8, ops: [] }).refetchBoard).toBe('b1');
  });
  it('a big batch without ops: read the page again', () => {
    expect(applyMessage(base(), { t: 'board', l: 'L', s: 6, i: 'b1', r: 4, b: 3 }).refetchBoard).toBe('b1');
  });
  it('a page not opened yet only learns the new rev', () => {
    const s = { ...base(), boards: {} };
    const out = applyMessage(s, { t: 'board', l: 'L', s: 6, i: 'b1', r: 4, b: 3, ops: [] });
    expect(out.state.items[0].rev).toBe(4);
    expect(out.refetchBoard).toBeUndefined();
  });
  it('a fresh live_state keeps the pages already read', () => {
    const cur = base();
    const merged = mergeFetched(cur, { ok: true, lesson: { id: 'L', seq: 7 }, items: cur.items });
    expect(merged.boards.b1.rev).toBe(3);
  });
});

describe('createSender with merge (nothing drawn is lost)', () => {
  it('ops pushed while one batch is in flight go together next; a failed batch is retried with the new ops after it', async () => {
    const calls = [];
    let fail = true;
    const timers = [];
    const s = createSender(async (_k, ops) => { calls.push(ops.map((o) => o.id).join(',')); if (fail) { fail = false; return { error: 'x' }; } return { data: { ok: true } }; },
      { interval: 0, merge: mergeOps, setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => {} });
    s.push('b', [{ o: 'del', id: 'a' }]);
    s.push('b', [{ o: 'del', id: 'b' }]);
    await Promise.resolve(); await Promise.resolve();
    timers.splice(0).forEach((f) => f());
    await new Promise((r) => { setTimeout(r, 0); });
    expect(calls[0]).toBe('a');
    expect(calls[1]).toBe('a,b');
  });
});

describe('boardIntervalFor (monthly message quota)', async () => {
  const { boardIntervalFor } = await import('../../liveSync');
  it('small groups are fast, a class of 40 sends once a second', () => {
    expect(boardIntervalFor(3)).toBe(150);
    expect(boardIntervalFor(39)).toBe(1000);
    expect(boardIntervalFor(200)).toBe(1200);
  });
});

describe('screen-sized tools (Yoav, 31.12)', () => {
  it('a width picked on the screen is stored in board units, finer when zoomed in', () => {
    expect(toBoard(4, 1)).toBe(4);
    expect(toBoard(4, 2)).toBe(2);
    expect(toBoard(6, 8)).toBe(0.75);
    expect(toBoard(1.5, 0.5)).toBe(3);
  });
});

describe('the partial eraser', () => {
  const line = { k: 's', c: '#000', w: 2, p: [0, 0, 100, 0] };
  it('cuts a stroke where it was touched, even between two far points', () => {
    const rest = eraseStroke(line, 50, 0, 5);
    expect(rest).toHaveLength(2);
    expect(rest[0].p[0]).toBe(0);
    expect(Math.max(...rest[0].p.filter((_, i) => i % 2 === 0))).toBeLessThan(50 - 5);
    expect(Math.min(...rest[1].p.filter((_, i) => i % 2 === 0))).toBeGreaterThan(50 + 5);
    expect(rest[1].p.slice(-2)).toEqual([100, 0]);
    expect(rest.every((v) => v.k === 's' && v.c === '#000' && v.w === 2)).toBe(true);
  });
  it('leaves what it did not touch, and removes a stroke covered whole', () => {
    expect(eraseStroke(line, 50, 30, 5)).toBeNull();
    expect(eraseStroke({ ...line, p: [0, 0, 4, 0] }, 2, 0, 10)).toEqual([]);
  });
  it('keeps a marker a marker, turns a plain line into a stroke, and never cuts shapes, text or arrows', () => {
    expect(eraseStroke({ ...line, h: 1 }, 50, 0, 5)[0].h).toBe(1);
    const fromLine = eraseStroke({ k: 'l', c: '#111', w: 3, a: [0, 0, 100, 0] }, 0, 0, 5);
    expect(fromLine).toHaveLength(1);
    expect(fromLine[0]).toMatchObject({ k: 's', c: '#111', w: 3 });
    expect(eraseStroke({ k: 'l', c: '#111', w: 3, a: [0, 0, 100, 0], ar: 1 }, 50, 0, 5)).toBeNull();
    expect(eraseStroke({ k: 'r', c: '#111', w: 3, b: [0, 0, 100, 100] }, 0, 50, 5)).toBeNull();
    expect(eraseStroke({ k: 'm', s: 20, b: [0, 0, 100], md: 'x' }, 10, 10, 5)).toBeNull();
  });
  it('follows the pointer path in short steps', () => {
    expect(eraserPath(null, { x: 1, y: 1 }, 4)).toEqual([{ x: 1, y: 1 }]);
    const path = eraserPath({ x: 0, y: 0 }, { x: 20, y: 0 }, 4);
    expect(path.at(-1)).toEqual({ x: 20, y: 0 });
    expect(path.length).toBe(10);
  });
});

describe('text direction and the mouse wheel', () => {
  it('knows English from Hebrew by the first letter', () => {
    expect(startsLtr('f(x) = 2')).toBe(true);
    expect(startsLtr('12 apples')).toBe(true);
    expect(startsLtr('נתונה הפונקציה f')).toBe(false);
    expect(startsLtr('')).toBe(false);
  });
  it('tells a mouse wheel notch from a touchpad scroll', () => {
    expect(isMouseWheel({ deltaMode: 0, deltaX: 0, deltaY: 100 })).toBe(true);
    expect(isMouseWheel({ deltaMode: 1, deltaX: 0, deltaY: 3 })).toBe(true);
    expect(isMouseWheel({ deltaMode: 0, deltaX: 0, deltaY: 4.5 })).toBe(false);
    expect(isMouseWheel({ deltaMode: 0, deltaX: 12, deltaY: 100 })).toBe(false);
  });
});

describe('shapes with corners that can be dragged (Yoav, 1.1)', () => {
  it('a parallelogram and a trapezoid are polygons drawn in their box', async () => {
    const { parallelogram, trapezoid, polygonFrom, bboxOf } = await import('../boardModel');
    const par = polygonFrom({ c: '#000', w: 2 }, parallelogram([0, 0, 100, 40]));
    expect(par.k).toBe('g');
    expect(par.q).toEqual([25, 0, 100, 0, 75, 40, 0, 40]);
    expect(bboxOf(par)).toEqual({ x: 0, y: 0, w: 100, h: 40 });
    expect(polygonFrom({ c: '#000', w: 2 }, trapezoid([0, 0, 100, 40])).q).toEqual([25, 0, 75, 0, 100, 40, 0, 40]);
  });

  it('a triangle corner dragged straight below its neighbour makes a right triangle (snaps within reach)', async () => {
    const { moveVertex, polyOf } = await import('../boardModel');
    const tri = { k: 't', c: '#000', w: 2, b: [0, 0, 100, 80] };   // corners: (50,0) (100,80) (0,80)
    const v = moveVertex(tri, 0, 3, 5, 6);                           // top corner dragged to just right of the left corner
    expect(v.k).toBe('g');
    expect(polyOf(v)).toEqual([[0, 5], [100, 80], [0, 80]]);          // x snapped to 0: a vertical side, a right angle
    expect(polyOf(moveVertex(tri, 0, 3, 5, 0))).toEqual([[3, 5], [100, 80], [0, 80]]); // no snap (Shift)
  });

  it('a rectangle corner dragged turns it into a polygon that keeps its colour, width and fill', async () => {
    const { moveVertex } = await import('../boardModel');
    const v = moveVertex({ k: 'r', c: '#123', w: 3, f: '#dbeafe', b: [10, 10, 50, 30] }, 2, 80, 60);
    expect(v).toEqual({ k: 'g', c: '#123', w: 3, f: '#dbeafe', q: [10, 10, 60, 10, 80, 60, 10, 40] });
  });

  it('a polygon is hit on its edge, inside only when filled, and moves and scales with its corners', async () => {
    const { hits, translate, rescale } = await import('../boardModel');
    const g = { k: 'g', c: '#000', w: 2, q: [0, 0, 100, 0, 100, 100, 0, 100] };
    expect(hits(g, 50, 1, 3)).toBe(true);
    expect(hits(g, 50, 50, 3)).toBe(false);
    expect(hits({ ...g, f: '#fef3c7' }, 50, 50, 3)).toBe(true);
    expect(translate(g, 5, -5).q).toEqual([5, -5, 105, -5, 105, 95, 5, 95]);
    expect(rescale(g, { x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 200, h: 50 }).q).toEqual([0, 0, 200, 0, 200, 50, 0, 50]);
  });
});

describe('laser pointer', () => {
  it('a batch carries the recent path, times counted back from its newest point; it is never drawn', async () => {
    const { laserValue, drawable, LASER_ID } = await import('../boardModel');
    const v = laserValue([[10.04, 20, 1000], [30, 40.26, 1100]], 300);
    expect(v).toEqual({ k: 'L', on: true, e: 1100, d: 300, p: [[10, 20, -100], [30, 40.3, 0]] });
    const objs = new Map([[LASER_ID, { id: LASER_ID, z: -1, v }], ['a', { id: 'a', z: 1, v: { k: 's', p: [] } }]]);
    expect(drawable(objs).map((o) => o.id)).toEqual(['a']);
  });

  it('a student plays the path one batch later at the same pace, skips what it already played, and never goes back in time', async () => {
    const { laserSchedule, laserAt } = await import('../boardModel');
    const a = laserSchedule({ k: 'L', on: true, e: 5000, d: 300, p: [[0, 0, -200], [10, 0, -100], [20, 0, 0]] }, 1000);
    expect(a.pts.map((q) => q.at)).toEqual([1180, 1280, 1380]);
    const b = laserSchedule({ k: 'L', on: true, e: 5100, d: 300, p: [[10, 0, -200], [20, 0, -100], [30, 0, 0]] }, 1050, a.lastAbs, a.lastAt);
    expect(b.pts).toEqual([{ x: 30, y: 0, at: 1430 }]);
    expect(laserAt([...a.pts, ...b.pts], 1330)).toEqual({ x: 15, y: 0 });
    expect(laserAt(a.pts, 1000)).toBeNull();
    expect(laserSchedule({ k: 'L', on: false }, 2000).hide).toBe(true);
  });
});
