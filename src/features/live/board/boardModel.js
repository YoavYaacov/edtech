// Pure logic of the live whiteboard (M29): no React, no network. Tested in __tests__/boardModel.test.js.
//
// The board is infinite. Coordinates are "world" units (1 unit = 1 CSS pixel at zoom 1). An object is { id, z, v }:
//   s  stroke     { k:'s', c, w, p:[x,y,x,y…], h?:1 (marker) }
//   l  line       { k:'l', c, w, a:[x1,y1,x2,y2], ar?:1 (arrow at the end) }
//   r  rectangle  { k:'r', c, w, b:[x,y,w,h], f?: fill }      e ellipse, t triangle, x axes: the same fields
//   g  polygon    { k:'g', c, w, q:[x,y,x,y…], f?: fill }      (parallelogram, trapezoid, or a shape whose corners were dragged)
//   m  text       { k:'m', c, s: font size, b:[x,y,w,h?], md }   (Markdown with $…$ formulas, like everywhere in the app)
//   f  formula    { k:'f', c, s, x, y, tex }                     (one formula from the formula editor)
//   i  image      { k:'i', b:[x,y,w,h], src: storage path }
//   _view  { k:'view', b:[x,y,w,h] }  the area the teacher looks at (students follow it)
//   _bg    { k:'bg', v:'plain'|'grid'|'dots' }
// Ops (sent to the database and to the class, live_board_push): put {id, z, v} · pts {id, p} (more points of a stroke)
// · del {id} · clr.

export const VIEW_ID = '_view';
export const BG_ID = '_bg';
// the laser pointer: one object that is never drawn as such. { k: 'L', on, e: teacher's clock at the newest point,
// d: how often the teacher's batches go out (ms), p: [[x, y, t], ...] where t is ms before e (0 or less) }
export const LASER_ID = '_laser';

// Ink on a light board. Clear, distinct hues (no red beside green), each also named for the tooltip.
export const INKS = [
  { c: '#1f2937', name: 'שחור' },
  { c: '#64748b', name: 'אפור' },
  { c: '#1e3a8a', name: 'כחול כהה' },
  { c: '#2563eb', name: 'כחול' },
  { c: '#0ea5e9', name: 'תכלת' },
  { c: '#0e9aa7', name: 'טורקיז' },
  { c: '#7c3aed', name: 'סגול' },
  { c: '#c026d3', name: 'סגלגל' },
  { c: '#d6336c', name: 'ורוד' },
  { c: '#e8590c', name: 'כתום' },
  { c: '#b08800', name: 'חרדל' },
  { c: '#8b5a2b', name: 'חום' },
];
// a marker is see-through (half), so its colours are light
export const MARKERS = [
  { c: '#fde047', name: 'צהוב' },
  { c: '#fdba74', name: 'כתום' },
  { c: '#f9a8d4', name: 'ורוד' },
  { c: '#c4b5fd', name: 'סגול' },
  { c: '#93c5fd', name: 'תכלת' },
  { c: '#5eead4', name: 'טורקיז' },
  { c: '#cbd5e1', name: 'אפור' },
];
export const MARKER_ALPHA = 0.5;
export const FILLS = [null, '#dbeafe', '#fef3c7', '#fce7f3', '#ede9fe', '#ccfbf1'];
// Widths and sizes are in SCREEN pixels: what the teacher picks is what is seen at the current zoom. A stroke is stored in
// board units (width / zoom), so after zooming in the same pen writes finer on the board (Yoav, 31.12).
export const WIDTHS = [1.5, 2.5, 4, 6, 9, 14];
export const MARKER_WIDTHS = [10, 16, 24, 34, 48];
export const ERASER_SIZES = [10, 20, 34, 54, 80];
export const TEXT_SIZES = [18, 26, 38, 56];
// screen size -> board units at zoom z (kept short: 2 decimals)
export const toBoard = (n, z) => Math.max(0.01, Math.round((n / (z || 1)) * 100) / 100);

export const newId = () => {
  const r = globalThis.crypto?.getRandomValues ? globalThis.crypto.getRandomValues(new Uint32Array(3)) : [Math.random() * 2 ** 32, Math.random() * 2 ** 32, Math.random() * 2 ** 32];
  return Array.from(r, (n) => (n >>> 0).toString(36)).join('').slice(0, 16);
};

// ---------- the object set ----------
// objs: Map id -> { id, z, v }. Returns a new Map (the old one is never changed).
export function applyOps(objs, ops) {
  const next = new Map(objs);
  for (const op of ops ?? []) {
    if (!op || typeof op !== 'object') continue;
    if (op.o === 'put' && op.id && op.v) next.set(op.id, { id: op.id, z: Number(op.z) || 0, v: op.v });
    else if (op.o === 'pts' && op.id) {
      const cur = next.get(op.id);
      if (cur && cur.v.k === 's' && Array.isArray(op.p)) next.set(op.id, { ...cur, v: { ...cur.v, p: [...(cur.v.p ?? []), ...op.p] } });
    } else if (op.o === 'del' && op.id) next.delete(op.id);
    else if (op.o === 'clr') next.clear();
  }
  return next;
}

export const fromList = (list) => new Map((list ?? []).filter((o) => o?.id && o.v).map((o) => [o.id, { id: o.id, z: Number(o.z) || 0, v: o.v }]));

// drawing order (the special objects are not drawn)
export function drawable(objs) {
  return [...objs.values()].filter((o) => o.id !== VIEW_ID && o.id !== BG_ID && o.id !== LASER_ID).sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
}
export const topZ = (objs) => [...objs.values()].reduce((m, o) => Math.max(m, o.z || 0), 0);

// ---------- the teacher's send queue ----------
// Batches waiting to be sent are merged so a stroke being drawn goes as one put + a growing pts, never hundreds of ops.
export function mergeOps(a, b) {
  const out = [...(a ?? [])];
  for (const op of b ?? []) {
    const last = out[out.length - 1];
    if (op.o === 'pts' && last && last.id === op.id && (last.o === 'pts' || (last.o === 'put' && last.v?.k === 's'))) {
      out[out.length - 1] = last.o === 'pts' ? { ...last, p: [...last.p, ...op.p] } : { ...last, v: { ...last.v, p: [...(last.v.p ?? []), ...op.p] } };
      continue;
    }
    if (op.o === 'put') {
      // a newer whole object replaces an older put (and the points sent for it) still waiting in this batch
      const at = out.findIndex((x) => x.o === 'put' && x.id === op.id);
      if (at >= 0 && !out.slice(at + 1).some((x) => x.id === op.id && x.o === 'del')) {
        for (let i = out.length - 1; i >= at; i -= 1) if (out[i].id === op.id && (out[i].o === 'put' || out[i].o === 'pts')) out.splice(i, 1);
      }
    }
    if (op.o === 'clr') { out.length = 0; }
    out.push(op);
  }
  return out;
}

// split a long batch (the database takes at most 300 ops per call)
export function chunkOps(ops, max = 250) {
  const out = [];
  for (let i = 0; i < ops.length; i += max) out.push(ops.slice(i, i + max));
  return out;
}

// ---------- geometry ----------
export function bboxOf(v, measured) {
  if (!v) return null;
  switch (v.k) {
    case 's': {
      const p = v.p ?? [];
      if (p.length < 2) return null;
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (let i = 0; i + 1 < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
      const pad = (v.w ?? 4) / 2;
      return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
    }
    case 'l': {
      const [x1, y1, x2, y2] = v.a ?? [0, 0, 0, 0];
      const pad = Math.max(6, (v.w ?? 4) * 2);
      return { x: Math.min(x1, x2) - pad, y: Math.min(y1, y2) - pad, w: Math.abs(x2 - x1) + 2 * pad, h: Math.abs(y2 - y1) + 2 * pad };
    }
    case 'r': case 'e': case 't': case 'x': case 'i': {
      const [x, y, w, h] = v.b ?? [0, 0, 0, 0];
      return { x, y, w, h };
    }
    case 'g': {
      const q = v.q ?? [];
      if (q.length < 4) return null;
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (let i = 0; i + 1 < q.length; i += 2) { x0 = Math.min(x0, q[i]); x1 = Math.max(x1, q[i]); y0 = Math.min(y0, q[i + 1]); y1 = Math.max(y1, q[i + 1]); }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    case 'm': {
      const [x, y, w] = v.b ?? [0, 0, 300];
      if (measured?.w != null) return { x: x + (measured.dx ?? 0), y, w: measured.w, h: measured.h };
      return { x, y, w, h: v.b?.[3] ?? (v.s ?? 26) * 1.6 };
    }
    case 'f': return { x: v.x ?? 0, y: v.y ?? 0, w: measured?.w ?? (v.s ?? 30) * 3, h: measured?.h ?? (v.s ?? 30) * 1.6 };
    default: return null;
  }
}

export function unionBox(boxes) {
  const list = boxes.filter(Boolean);
  if (!list.length) return null;
  const x0 = Math.min(...list.map((b) => b.x)); const y0 = Math.min(...list.map((b) => b.y));
  const x1 = Math.max(...list.map((b) => b.x + b.w)); const y1 = Math.max(...list.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const distSeg = (px, py, x1, y1, x2, y2) => {
  const dx = x2 - x1; const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
};

// Is world point (x, y) on the object? tol in world units.
export function hits(v, x, y, tol, measured) {
  const b = bboxOf(v, measured);
  if (!b || x < b.x - tol || x > b.x + b.w + tol || y < b.y - tol || y > b.y + b.h + tol) return false;
  const reach = tol + (v.w ?? 4) / 2;
  if (v.k === 's') {
    const p = v.p ?? [];
    if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) <= reach;
    for (let i = 0; i + 3 < p.length; i += 2) if (distSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= reach) return true;
    return false;
  }
  if (v.k === 'l') { const [x1, y1, x2, y2] = v.a; return distSeg(x, y, x1, y1, x2, y2) <= reach; }
  if (v.k === 'g') {
    const pts = polyOf(v);
    if (pts.some((a, i) => distSeg(x, y, ...a, ...pts[(i + 1) % pts.length]) <= reach)) return true;
    return Boolean(v.f) && inside(pts, x, y); // a filled shape is hit anywhere inside, an empty one on its edge only
  }
  if ((v.k === 'r' || v.k === 'e' || v.k === 't') && !v.f) {
    // an empty outline is hit on its edge only (so what is drawn inside it can still be picked)
    const [bx, by, bw, bh] = v.b;
    if (v.k === 'r') return [[bx, by, bx + bw, by], [bx + bw, by, bx + bw, by + bh], [bx + bw, by + bh, bx, by + bh], [bx, by + bh, bx, by]].some((s) => distSeg(x, y, ...s) <= reach);
    if (v.k === 't') return triangle(v.b).reduce((ok, _, i, pts) => ok || distSeg(x, y, ...pts[i], ...pts[(i + 1) % 3]) <= reach, false);
    const rx = bw / 2; const ry = bh / 2;
    if (rx < 1 || ry < 1) return true;
    const d = Math.hypot((x - bx - rx) / rx, (y - by - ry) / ry);
    return Math.abs(d - 1) * Math.min(rx, ry) <= reach;
  }
  return true;
}

export const triangle = ([x, y, w, h]) => [[x + w / 2, y], [x + w, y + h], [x, y + h]];

// A parallelogram and a trapezoid drawn in a box, as the corners of a polygon (Yoav, 1.1)
export const parallelogram = ([x, y, w, h]) => [[x + w * 0.25, y], [x + w, y], [x + w * 0.75, y + h], [x, y + h]];
export const trapezoid = ([x, y, w, h]) => [[x + w * 0.25, y], [x + w * 0.75, y], [x + w, y + h], [x, y + h]];
const flat = (pts) => pts.flatMap(([px, py]) => [Math.round(px * 10) / 10, Math.round(py * 10) / 10]);
export const polygonFrom = (v, pts) => ({ k: 'g', c: v.c, w: v.w, q: flat(pts), ...(v.f ? { f: v.f } : {}) });

// The corners of a shape whose corners can be dragged one by one: rectangle, triangle, polygon. Otherwise null.
export function polyOf(v) {
  if (!v) return null;
  if (v.k === 'g') { const q = v.q ?? []; const out = []; for (let i = 0; i + 1 < q.length; i += 2) out.push([q[i], q[i + 1]]); return out.length >= 3 ? out : null; }
  if (v.k === 't' && v.b) return triangle(v.b);
  if (v.k === 'r' && v.b) { const [x, y, w, h] = v.b; return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; }
  return null;
}

// Corner i moved to (x, y): the shape becomes (or stays) a polygon. A corner close to level with or straight above
// a neighbour snaps to it (within `snap` world units), so a right angle is easy to make, as in a right triangle.
export function moveVertex(v, i, x, y, snap = 0) {
  const pts = polyOf(v);
  if (!pts || !pts[i]) return v;
  let nx = x; let ny = y;
  if (snap > 0) {
    for (const n of [pts[(i + pts.length - 1) % pts.length], pts[(i + 1) % pts.length]]) {
      if (Math.abs(nx - n[0]) <= snap) nx = n[0];
      if (Math.abs(ny - n[1]) <= snap) ny = n[1];
    }
  }
  const next = pts.map((p, j) => (j === i ? [nx, ny] : p));
  return polygonFrom(v, next);
}

// is (x, y) inside the polygon (even-odd rule)
function inside(pts, x, y) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i]; const [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// the topmost object under the point
export function pick(list, x, y, tol, measure = () => null) {
  for (let i = list.length - 1; i >= 0; i -= 1) if (hits(list[i].v, x, y, tol, measure(list[i].id))) return list[i];
  return null;
}

const overlaps = (a, b) => a && b && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export function inBox(list, box, measure = () => null) {
  return list.filter((o) => overlaps(bboxOf(o.v, measure(o.id)), box));
}

// moved by (dx, dy)
export function translate(v, dx, dy) {
  const r = (n) => Math.round(n * 10) / 10;
  switch (v.k) {
    case 's': return { ...v, p: (v.p ?? []).map((n, i) => r(n + (i % 2 ? dy : dx))) };
    case 'l': return { ...v, a: v.a.map((n, i) => r(n + (i % 2 ? dy : dx))) };
    case 'f': return { ...v, x: r((v.x ?? 0) + dx), y: r((v.y ?? 0) + dy) };
    case 'g': return { ...v, q: (v.q ?? []).map((n, i) => r(n + (i % 2 ? dy : dx))) };
    default: return v.b ? { ...v, b: v.b.map((n, i) => (i < 2 ? r(n + (i ? dy : dx)) : n)) } : v;
  }
}

// scaled from box `from` to box `to` (resize by the corner handle)
export function rescale(v, from, to) {
  const sx = from.w ? to.w / from.w : 1; const sy = from.h ? to.h / from.h : 1;
  const X = (x) => Math.round((to.x + (x - from.x) * sx) * 10) / 10;
  const Y = (y) => Math.round((to.y + (y - from.y) * sy) * 10) / 10;
  const k = Math.max(0.05, (sx + sy) / 2);
  switch (v.k) {
    case 's': return { ...v, p: (v.p ?? []).map((n, i) => (i % 2 ? Y(n) : X(n))) };
    case 'l': return { ...v, a: [X(v.a[0]), Y(v.a[1]), X(v.a[2]), Y(v.a[3])] };
    case 'g': return { ...v, q: (v.q ?? []).map((n, i) => (i % 2 ? Y(n) : X(n))) };
    case 'f': return { ...v, x: X(v.x), y: Y(v.y), s: Math.max(0.5, Math.round((v.s ?? 30) * k * 100) / 100) };
    case 'm': return { ...v, b: [X(v.b[0]), Y(v.b[1]), Math.max(4, Math.round(v.b[2] * sx * 10) / 10), v.b[3] ? Math.round(v.b[3] * sy) : v.b[3]], s: Math.max(0.5, Math.round((v.s ?? 26) * k * 100) / 100) };
    default: return v.b ? { ...v, b: [X(v.b[0]), Y(v.b[1]), Math.max(4, Math.round(v.b[2] * sx)), Math.max(4, Math.round(v.b[3] * sy))] } : v;
  }
}

// a box from two corners (any direction); square = keep it square (Shift)
export function boxFrom(x1, y1, x2, y2, square = false) {
  let w = x2 - x1; let h = y2 - y1;
  if (square) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
  return [Math.round(Math.min(x1, x1 + w)), Math.round(Math.min(y1, y1 + h)), Math.round(Math.abs(w)), Math.round(Math.abs(h))];
}

// A line snaps to 0/45/90° when within 6° (Shift: always)
export function snapLine(x1, y1, x2, y2, always = false) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (!len) return [x1, y1, x2, y2];
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const step = Math.PI / 4;
  const snapped = Math.round(ang / step) * step;
  if (!always && Math.abs(snapped - ang) > (6 * Math.PI) / 180) return [x1, y1, Math.round(x2), Math.round(y2)];
  return [x1, y1, Math.round(x1 + Math.cos(snapped) * len), Math.round(y1 + Math.sin(snapped) * len)];
}

// ---------- strokes ----------
// a smooth path through the points (quadratic curves through the midpoints)
export function strokePath(p) {
  const n = Math.floor((p?.length ?? 0) / 2);
  if (!n) return '';
  if (n === 1) return `M${p[0]} ${p[1]}l0.01 0`;
  if (n === 2) return `M${p[0]} ${p[1]}L${p[2]} ${p[3]}`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 1; i < n - 1; i += 1) {
    const x = p[2 * i]; const y = p[2 * i + 1];
    const mx = (x + p[2 * i + 2]) / 2; const my = (y + p[2 * i + 3]) / 2;
    d += `Q${x} ${y} ${r1(mx)} ${r1(my)}`;
  }
  return `${d}L${p[2 * n - 2]} ${p[2 * n - 1]}`;
}
const r1 = (n) => Math.round(n * 10) / 10;

// a new point is kept only when it moved at least `min` world units (fewer bytes, same look)
export function addPoint(points, x, y, min) {
  const n = points.length;
  if (n >= 2 && Math.hypot(x - points[n - 2], y - points[n - 1]) < min) return false;
  points.push(r1(x), r1(y));
  return true;
}

// ---------- the partial eraser ----------
// What is left of a stroke (or a plain line, which then becomes a stroke) after a round eraser at (cx, cy) with radius r
// passed over it: null = not touched; [] = all gone; otherwise the pieces, each a stroke like the original.
// Segments that cross the eraser are split into short steps first, so a long fast line is cut exactly where it was touched.
export function eraseStroke(v, cx, cy, r) {
  let p;
  if (v?.k === 's') p = v.p ?? [];
  else if (v?.k === 'l' && !v.ar) p = v.a;
  else return null;
  const reach = r + (v.w ?? 4) / 2;
  const b = bboxOf(v);
  if (!b || cx < b.x - r || cx > b.x + b.w + r || cy < b.y - r || cy > b.y + b.h + r) return null;
  const n = Math.floor(p.length / 2);
  const inside = (x, y) => Math.hypot(x - cx, y - cy) <= reach;
  if (n === 1) return inside(p[0], p[1]) ? [] : null;
  // dense copy of the points, finer only near the eraser
  const pts = [p[0], p[1]];
  let touched = inside(p[0], p[1]);
  const step = Math.max(reach / 3, 0.05);
  for (let i = 1; i < n; i += 1) {
    const x0 = p[2 * i - 2]; const y0 = p[2 * i - 1]; const x1 = p[2 * i]; const y1 = p[2 * i + 1];
    if (distSeg(cx, cy, x0, y0, x1, y1) <= reach) {
      touched = true;
      const k = Math.min(400, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
      for (let j = 1; j < k; j += 1) pts.push(r1(x0 + ((x1 - x0) * j) / k), r1(y0 + ((y1 - y0) * j) / k));
    }
    pts.push(x1, y1);
  }
  if (!touched) return null;
  const pieces = [];
  let cur = [];
  for (let i = 0; i + 1 < pts.length; i += 2) {
    if (inside(pts[i], pts[i + 1])) { if (cur.length >= 4) pieces.push(cur); cur = []; } else cur.push(pts[i], pts[i + 1]);
  }
  if (cur.length >= 4) pieces.push(cur);
  const base = { k: 's', c: v.c, w: v.w, ...(v.h ? { h: 1 } : {}) };
  return pieces.map((q) => ({ ...base, p: q }));
}

// the eraser's path between two pointer positions, as centres no further apart than half its radius
export function eraserPath(a, b, r) {
  if (!a) return [b];
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const k = Math.max(1, Math.min(200, Math.ceil(d / Math.max(r / 2, 0.01))));
  const out = [];
  for (let j = 1; j <= k; j += 1) out.push({ x: a.x + ((b.x - a.x) * j) / k, y: a.y + ((b.y - a.y) * j) / k });
  return out;
}

// Does a text start in a left-to-right language? (a new English text box starts at the click; Hebrew ends there)
export const startsLtr = (s) => /^[^\u0590-\u05FF\u0600-\u06FFA-Za-z]*[A-Za-z]/.test(s ?? '');

// A mouse wheel moves in whole notches (lines, or steps of about 100 pixels, straight up or down); a touchpad scrolls in
// small, smooth amounts, often sideways too. The mouse wheel zooms; the touchpad moves the board.
export const isMouseWheel = (e) => e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));

// ---------- the camera ----------
// camera { x, y, z }: world point (x, y) is at the screen's top-left, z = zoom.
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
export const clampZoom = (z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
export const toWorld = (cam, sx, sy) => ({ x: cam.x + sx / cam.z, y: cam.y + sy / cam.z });
export const visibleRect = (cam, size) => ({ x: cam.x, y: cam.y, w: size.w / cam.z, h: size.h / cam.z });

// zoom around a screen point
export function zoomAt(cam, sx, sy, z) {
  const nz = clampZoom(z);
  const w = toWorld(cam, sx, sy);
  return { x: w.x - sx / nz, y: w.y - sy / nz, z: nz };
}

// the camera that shows `rect` whole and centred on a screen of `size` (pad: screen pixels kept free around it)
export function fitRect(rect, size, pad = 16) {
  if (!rect || !size?.w || !size?.h || !rect.w || !rect.h) return null;
  const z = clampZoom(Math.min((size.w - 2 * pad) / rect.w, (size.h - 2 * pad) / rect.h));
  return { x: rect.x + rect.w / 2 - size.w / 2 / z, y: rect.y + rect.h / 2 - size.h / 2 / z, z };
}

// the teacher's view as sent to students: rounded, so tiny moves do not send messages
export function viewOf(cam, size) {
  const r = visibleRect(cam, size);
  return { k: 'view', b: [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)] };
}

export const sameView = (a, b) => Boolean(a && b && a.b && b.b && a.b.every((n, i) => Math.abs(n - b.b[i]) <= Math.max(2, b.b[2] * 0.01)));

// ---------- images ----------
// the size an image is placed at: at most 60% of the visible area, keeping its proportions
export function placeImage(iw, ih, view) {
  const maxW = view.w * 0.6; const maxH = view.h * 0.6;
  const k = Math.min(1, maxW / iw, maxH / ih);
  const w = Math.round(iw * k); const h = Math.round(ih * k);
  return [Math.round(view.x + (view.w - w) / 2), Math.round(view.y + (view.h - h) / 2), w, h];
}

// a storage path may be shown only when it belongs to this lesson's class (never a path from somewhere else)
export const imagePathOk = (path, classId) => typeof path === 'string' && Boolean(classId)
  && new RegExp(`^${classId}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.(png|jpg|webp)$`).test(path);

// ---------- the laser pointer ----------
// The teacher keeps the last LASER_KEEP ms of the pointer's path ([x, y, clock ms]); every batch carries that window, so a
// batch that replaces an older one still waiting loses no point.
export const LASER_KEEP = 2000;
export function laserValue(buf, interval) {
  if (!buf?.length) return { k: 'L', on: true, e: 0, d: interval, p: [] };
  const e = buf[buf.length - 1][2];
  return { k: 'L', on: true, e, d: interval, p: buf.map(([x, y, t]) => [r1(x), r1(y), Math.round(t - e)]) };
}
export const LASER_OFF = { k: 'L', on: false };

// A student plays the path it receives a little later than the teacher drew it (one batch's time), at the same pace, so
// the dot moves smoothly between batches. Points it already played are skipped; play times never go backwards.
// Returns { pts: [{ x, y, at }], lastAbs, lastAt, hide } (at on the student's own clock; hide: the teacher turned it off).
export function laserSchedule(v, now, lastAbs = -Infinity, lastAt = -Infinity) {
  if (!v || v.k !== 'L' || !v.on) return { pts: [], lastAbs, lastAt, hide: true };
  const d = Math.max(0, Math.min(1500, Number(v.d) || 300)) + 80;
  const end = now + d;
  const e = Number(v.e) || 0;
  const pts = [];
  let la = lastAbs; let lt = lastAt;
  for (const q of Array.isArray(v.p) ? v.p : []) {
    if (!Array.isArray(q) || q.length < 3) continue;
    const abs = e + Number(q[2]);
    if (!(abs > la)) continue;
    const at = Math.max(end + Number(q[2]), lt + 1);
    pts.push({ x: Number(q[0]), y: Number(q[1]), at });
    la = abs; lt = at;
  }
  return { pts, lastAbs: la, lastAt: lt, hide: false };
}

// where the dot is at time `now` on a path of { x, y, at } (null before the first point)
export function laserAt(pts, now) {
  if (!pts.length || now < pts[0].at) return null;
  let i = pts.length - 1;
  while (i > 0 && pts[i].at > now) i -= 1;
  const a = pts[i]; const b = pts[i + 1];
  if (!b) return { x: a.x, y: a.y };
  const k = (now - a.at) / Math.max(1, b.at - a.at);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}
