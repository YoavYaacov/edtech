import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BringToFront, Circle, CopyPlus, Eraser, Grid3x3, Grip, Hand, Highlighter, ImagePlus, Minus, MousePointer2, MoveUpRight, PenLine,
  Pencil, Redo2, Scan, Shapes, Sigma, Square, SquareDashed, Trash2, Triangle, Type, Undo2, ZoomIn, ZoomOut, Axis3d, X,
} from 'lucide-react';
import IconButton from '../../../components/ui/IconButton';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import katex from 'katex';
import { hasEmptySlot, sanitizeLatex } from '../../../components/markdown/math/mathLatex';
import { LoadingState } from '../../../components/ui/States';
import { showToast } from '../../../components/ui/Toast';
import { useTooltip } from '../../../components/ui/Tooltip';
import { fetchBoard, makeBoardImage, pushBoard, signBoardImages, uploadBoardImage } from '../liveApi';
import { boardIntervalFor, createSender } from '../liveSync';
import BoardView from './BoardView';
import { LaserLayer } from './Laser';
import {
  BG_ID, LASER_ID, LASER_KEEP, LASER_OFF, laserValue, ERASER_SIZES, FILLS, INKS, MARKERS, MARKER_ALPHA, MARKER_WIDTHS, TEXT_SIZES, VIEW_ID, WIDTHS, addPoint, applyOps, bboxOf, boxFrom,
  chunkOps, clampZoom, drawable, eraseStroke, eraserPath, fitRect, fromList, imagePathOk, inBox, mergeOps, newId, pick, placeImage, rescale,
  isMouseWheel, sameView, snapLine, startsLtr, toBoard, toWorld, topZ, translate, unionBox, viewOf, visibleRect, zoomAt,
  moveVertex, parallelogram, polygonFrom, polyOf, trapezoid,
} from './boardModel';
import { liveBoard as t } from '../../../i18n/he';
import styles from './board.module.css';

const BoardFormulaInput = lazy(() => import('./BoardFormulaInput'));

// lucide has no parallelogram or trapezoid: two small icons drawn the same way (24×24, 2px line)
const polyIcon = (d) => function PolyIcon({ size = 24, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" {...rest}>
      <path d={d} />
    </svg>
  );
};
const Parallelogram = polyIcon('M7.5 5.5h14l-5 13h-14z');
const Trapezoid = polyIcon('M7 5.5h10l4.5 13h-19z');
// the laser pointer's icon: a dot with short rays
function LaserIcon({ size = 24, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...rest}>
      <circle cx="12" cy="12" r="3" fill="currentColor" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </svg>
  );
}
const SHAPES = [
  { key: 'line', icon: Minus }, { key: 'arrow', icon: MoveUpRight }, { key: 'rect', icon: Square },
  { key: 'ellipse', icon: Circle }, { key: 'triangle', icon: Triangle }, { key: 'parallelogram', icon: Parallelogram },
  { key: 'trapezoid', icon: Trapezoid }, { key: 'axes', icon: Axis3d },
];
const SHAPE_KEYS = new Set(SHAPES.map((s) => s.key));
const KEYS = { v: 'select', h: 'hand', p: 'pen', m: 'marker', e: 'eraser', l: 'line', a: 'arrow', r: 'rect', o: 'ellipse', t: 'text', f: 'formula' };
const BGS = ['grid', 'dots', 'plain'];
const BG_ICON = { grid: Grid3x3, dots: Grip, plain: SquareDashed };
// the four corners of a box, as [0 = left / 1 = right, 0 = top / 1 = bottom]
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]];
const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|MATH-FIELD)$/.test(el.tagName));

// The teacher's whiteboard page (M29). The drawing is kept here (objs) and sent in small batches (live_board_push);
// a stroke goes out while it is being drawn, so the class sees it written. The camera is free (infinite board); the area
// the teacher looks at is sent too ('_view'), and students follow it.
export default function TeacherBoard({ item, lessonId, classId, ended, limiter, members = 0, onSave, flushRef }) {
  const [objs, setObjsState] = useState(null);
  const objsRef = useRef(null);
  const setObjs = useCallback((next) => { objsRef.current = next; setObjsState(next); }, []);
  const [cam, setCamState] = useState({ x: 0, y: 0, z: 1 });
  const camRef = useRef(cam);
  const setCam = useCallback((c) => { camRef.current = c; setCamState(c); }, []);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const vp = useRef(null);
  const [tool, setToolState] = useState('pen');
  const toolRef = useRef('pen');
  const beforeLaser = useRef('pen'); // the tool that a second right-click goes back to
  const [shape, setShape] = useState('rect');
  const [ink, setInk] = useState(INKS[0].c);
  const [marker, setMarker] = useState(MARKERS[0].c);
  const [width, setWidth] = useState(WIDTHS[2]);           // screen pixels (see toBoard)
  const [markerWidth, setMarkerWidth] = useState(MARKER_WIDTHS[1]);
  const [eraserSize, setEraserSize] = useState(ERASER_SIZES[1]);
  const [eraserMode, setEraserMode] = useState('part');   // 'part' (only what it touches) | 'object' (the whole object)
  const [fill, setFill] = useState(null);
  const [textSize, setTextSize] = useState(TEXT_SIZES[1]);
  const [pop, setPop] = useState(null);          // 'pen' | 'marker' | 'eraser' | 'style' | 'shapes' | null
  const [sel, setSel] = useState(() => new Set());
  const [draft, setDraft] = useState(null);      // [{ id, v }] being drawn (shapes), not sent yet
  const [marquee, setMarquee] = useState(null);
  const [editor, setEditorState] = useState(null); // { kind: 'text'|'formula', id, at, orig, c, s, w, value } typed on the board
  const editorRef = useRef(null);
  const setEditor = useCallback((e) => { const next = typeof e === 'function' ? e(editorRef.current) : e; editorRef.current = next; setEditorState(next); }, []);
  const ringRef = useRef(null);
  const lastErase = useRef(null);
  const [askClear, setAskClear] = useState(false);
  const [urls, setUrls] = useState(() => new Map());
  const [, bump] = useState(0);
  const measured = useRef(new Map());
  const undoStack = useRef([]);
  const redoStack = useRef([]);
  const gesture = useRef(null);
  const pointers = useRef(new Map());
  const penSeen = useRef(false);
  const spaceDown = useRef(false);
  const [panning, setPanning] = useState(false);
  const fileRef = useRef(null);
  const localUrls = useRef(new Map());
  const setTool = (k) => { finishEditor(); if (k !== 'laser') beforeLaser.current = k; toolRef.current = k; setToolState(k); setPop(null); if (k !== 'select') setSel(new Set()); if (SHAPE_KEYS.has(k)) setShape(k); };
  // pen, marker and eraser: the first click picks the tool and opens its own palette; another click closes it
  const toolWithPop = (k) => { if (tool === k) { setPop((x) => (x === k ? null : k)); return; } setTool(k); setPop(k); };

  // ---------- loading ----------
  const load = useCallback(async () => {
    const { data, error } = await fetchBoard(item.id);
    setObjs(!error && data?.ok ? fromList(data.objects) : new Map());
  }, [item.id, setObjs]);
  useEffect(() => { load(); }, [load]);

  // ---------- sending ----------
  const sender = useMemo(() => createSender(async (itemId, ops) => {
    // the database takes up to 300 ops per call: long batches go in parts; parts already sent are taken out of the
    // batch, so a failure retries only what is left
    for (const part of chunkOps(ops)) {
      const res = await pushBoard(itemId, part);
      if (res.error || res.data?.ok === false) return res;
      ops.splice(0, part.length);
    }
    return { data: { ok: true }, error: null };
  }, {
    interval: boardIntervalFor(members), limiter, merge: mergeOps, onState: onSave,
    onRefused: (_k, _v, r) => { showToast(r?.reason === 'too_many' ? t.tooMany : t.refused, { kind: 'error' }); load(); },
  }), [limiter, members, onSave, load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (flushRef) flushRef.current = () => sender.flush();
    return () => { sender.flush(); if (flushRef) flushRef.current = null; };
  }, [sender, flushRef]);

  const commit = useCallback((ops, hist = null) => {
    if (ended || !ops?.length || !objsRef.current) return;
    setObjs(applyOps(objsRef.current, ops));
    sender.push(item.id, ops);
    if (hist) { undoStack.current.push(hist); if (undoStack.current.length > 200) undoStack.current.shift(); redoStack.current = []; bump((n) => n + 1); }
  }, [ended, sender, item.id, setObjs]);

  const undo = () => { const h = undoStack.current.pop(); if (!h) return; commit(h.undo); redoStack.current.push(h); setSel(new Set()); bump((n) => n + 1); };
  const redo = () => { const h = redoStack.current.pop(); if (!h) return; commit(h.redo); undoStack.current.push(h); setSel(new Set()); bump((n) => n + 1); };

  const list = useMemo(() => (objs ? drawable(objs) : []), [objs]);
  const nextZ = () => topZ(objsRef.current ?? new Map()) + 1;
  const bg = objs?.get(BG_ID)?.v?.v ?? 'grid';
  const measure = useCallback((id) => measured.current.get(id) ?? null, []);
  const onMeasure = useCallback((id, s) => { measured.current.set(id, s); }, []);

  // ---------- the camera ----------
  useEffect(() => {
    const el = vp.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [objs === null]); // eslint-disable-line react-hooks/exhaustive-deps
  // first look: where the teacher was (the saved view), else the drawing, else the origin
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !objs || !size.w) return;
    placed.current = true;
    const v = objs.get(VIEW_ID)?.v;
    const rect = v?.b ? { x: v.b[0], y: v.b[1], w: v.b[2], h: v.b[3] } : unionBox(list.map((o) => bboxOf(o.v)));
    const c = rect ? fitRect(rect, size, 0) : null;
    if (c) setCam(v?.b ? c : { ...c, z: Math.min(1, c.z) });
  }, [objs, size, list, setCam]);
  // the area seen is sent to the class (after the camera rests for a moment)
  useEffect(() => {
    if (!objs || !size.w || ended || !placed.current) return undefined;
    const timer = setTimeout(() => {
      const v = viewOf(camRef.current, size);
      if (!sameView(v, objsRef.current?.get(VIEW_ID)?.v)) commit([{ o: 'put', id: VIEW_ID, z: -1, v }]);
    }, 350);
    return () => clearTimeout(timer);
  }, [cam, size, objs === null, ended, commit]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomBy = (k, sx = size.w / 2, sy = size.h / 2) => setCam(zoomAt(camRef.current, sx, sy, camRef.current.z * k));
  const fitAll = () => {
    const box = unionBox(list.map((o) => bboxOf(o.v, measure(o.id))));
    if (box) setCam(fitRect(box, size, 40) ?? camRef.current);
  };

  // a mouse wheel zooms at the pointer; a touchpad's two-finger scroll moves the board and its pinch zooms (Ctrl+wheel)
  useEffect(() => {
    const el = vp.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const c = camRef.current;
      const sx = e.clientX - r.left; const sy = e.clientY - r.top;
      if (e.ctrlKey || e.metaKey) setCam(zoomAt(c, sx, sy, c.z * Math.exp(-e.deltaY * 0.0022)));
      else if (isMouseWheel(e) && !e.shiftKey) setCam(zoomAt(c, sx, sy, c.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      else if (e.shiftKey && !e.deltaX) setCam({ ...c, x: c.x + e.deltaY / c.z });
      else setCam({ ...c, x: c.x + e.deltaX / c.z, y: c.y + e.deltaY / c.z });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [objs === null, setCam]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- images ----------
  useEffect(() => {
    if (!objs) return;
    const need = [...new Set(list.filter((o) => o.v.k === 'i' && imagePathOk(o.v.src, classId) && !urls.has(o.v.src)).map((o) => o.v.src))];
    if (!need.length) return;
    const local = need.filter((p) => localUrls.current.has(p));
    const remote = need.filter((p) => !localUrls.current.has(p));
    if (local.length) setUrls((m) => new Map([...m, ...local.map((p) => [p, localUrls.current.get(p)])]));
    if (remote.length) signBoardImages(remote).then(({ data }) => { if (data) setUrls((m) => new Map([...m, ...Object.entries(data).filter(([, u]) => u)])); });
  }, [list, objs, classId, urls]);
  const imageUrl = useCallback((p) => (imagePathOk(p, classId) ? urls.get(p) ?? null : null), [urls, classId]);

  const addImage = useCallback(async (file) => {
    if (ended || !file) return;
    if (!/^image\//.test(file.type)) { showToast(t.imageType, { kind: 'error' }); return; }
    showToast(t.uploading);
    try {
      const { blob, w, h } = await makeBoardImage(file);
      const { data, error } = await uploadBoardImage(classId, lessonId, blob);
      if (error || !data?.path) throw error ?? new Error('upload');
      localUrls.current.set(data.path, URL.createObjectURL(blob));
      const b = placeImage(w, h, visibleRect(camRef.current, size));
      const id = newId();
      const op = { o: 'put', id, z: nextZ(), v: { k: 'i', b, src: data.path } };
      commit([op], { undo: [{ o: 'del', id }], redo: [op] });
      setTool('select'); setSel(new Set([id]));
    } catch { showToast(t.imageError, { kind: 'error' }); }
  }, [ended, classId, lessonId, size, commit]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- selection actions ----------
  const selected = list.filter((o) => sel.has(o.id));
  const selBox = selected.length ? unionBox(selected.map((o) => bboxOf(o.v, measure(o.id)))) : null;
  // one rectangle, triangle or polygon selected: each corner of the shape gets its own handle to drag (Yoav, 1.1)
  const vertexOf = selected.length === 1 && tool === 'select' && !ended && !editor ? selected[0] : null;
  const verts = vertexOf ? polyOf(vertexOf.v) : null;
  const handlePad = verts ? 16 : 4; // screen px between the box and its resize handles; further out when corner handles are shown
  // where the pointer is, in screen px: which corner of the shape, or which resize handle of the box
  const vertexAt = (q) => {
    if (!verts) return -1;
    const c = camRef.current;
    let best = -1; let bestD = 11;
    verts.forEach(([vx, vy], i) => { const d = Math.hypot(q.sx - (vx - c.x) * c.z, q.sy - (vy - c.y) * c.z); if (d < bestD) { bestD = d; best = i; } });
    return best;
  };
  const cornerAt = (q) => {
    if (!selBox) return null;
    const c = camRef.current; const pad = handlePad / c.z;
    return CORNERS.find(([cx, cy]) => Math.hypot(q.sx - (selBox.x - pad + cx * (selBox.w + 2 * pad) - c.x) * c.z,
      q.sy - (selBox.y - pad + cy * (selBox.h + 2 * pad) - c.y) * c.z) < 12) ?? null;
  };
  const removeSel = () => {
    if (!selected.length) return;
    commit(selected.map((o) => ({ o: 'del', id: o.id })), { undo: selected.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v })), redo: selected.map((o) => ({ o: 'del', id: o.id })) });
    setSel(new Set());
  };
  const duplicateSel = () => {
    if (!selected.length) return;
    let z = nextZ();
    const ops = selected.map((o) => ({ o: 'put', id: newId(), z: z++, v: translate(o.v, 24, 24) }));
    commit(ops, { undo: ops.map((x) => ({ o: 'del', id: x.id })), redo: ops });
    setSel(new Set(ops.map((x) => x.id)));
  };
  const frontSel = () => {
    if (!selected.length) return;
    let z = nextZ();
    const ops = selected.map((o) => ({ o: 'put', id: o.id, z: z++, v: o.v }));
    commit(ops, { undo: selected.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v })), redo: ops });
  };
  const clearAll = () => {
    setAskClear(false);
    const all = list.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v }));
    if (!all.length) return;
    const keep = [VIEW_ID, BG_ID].map((id) => objsRef.current.get(id)).filter(Boolean).map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v }));
    const ops = [{ o: 'clr' }, ...keep];
    commit(ops, { undo: all, redo: ops });
    setSel(new Set());
  };
  const nextBg = () => {
    const v = BGS[(BGS.indexOf(bg) + 1) % BGS.length];
    const old = objsRef.current.get(BG_ID);
    commit([{ o: 'put', id: BG_ID, z: -2, v: { k: 'bg', v } }], { undo: [old ? { o: 'put', id: BG_ID, z: -2, v: old.v } : { o: 'put', id: BG_ID, z: -2, v: { k: 'bg', v: 'grid' } }], redo: [{ o: 'put', id: BG_ID, z: -2, v: { k: 'bg', v } }] });
  };

  // ---------- text and formulas, typed straight onto the board ----------
  // A click opens a dashed box at that spot; what is typed shows there at the board's size and colour, and the class sees
  // it appear as it is typed. A click elsewhere, Escape (or Enter in a formula) finishes it.
  const openEditor = (kind, at, o = null) => {
    finishEditor();
    const z0 = camRef.current.z;
    const v = o?.v;
    const s0 = v?.s ?? (kind === 'formula' ? toBoard(textSize * 1.15, z0) : toBoard(textSize, z0));
    const w0 = v?.b?.[2] ?? toBoard(Math.max(240, Math.min(640, size.w * 0.45)), z0);
    setEditor({
      kind, id: o?.id ?? newId(), orig: o, at, c: v?.c ?? ink, s: s0, w: w0,
      y: kind === 'text' ? (v?.b?.[1] ?? Math.round((at.y - s0 * 0.7) * 10) / 10) : (v?.y ?? Math.round((at.y - s0 * 0.7) * 10) / 10),
      value: o ? (kind === 'text' ? v.md ?? '' : v.tex ?? '') : '', sent: false,
    });
  };
  // where a text box starts: an existing box keeps its place; a new one ends at the click for Hebrew, starts there for English
  const textX = (e, value) => (e.orig ? e.orig.v.b[0] : Math.round((startsLtr(value) ? e.at.x : e.at.x - e.w) * 10) / 10);
  const formulaTex = (latex) => {
    const out = sanitizeLatex(latex ?? '').trim();
    if (!out) return '';
    const tex = hasEmptySlot(latex) ? out.replace(/\\placeholder(?:\[[^\]]*\])?\{\s*\}/g, '\\square') : out;
    try { katex.renderToString(tex, { throwOnError: true, strict: 'ignore' }); return tex; } catch { return null; }
  };
  const editorObject = (e, value) => {
    if (e.kind === 'text') {
      if (!value.trim()) return null;
      return { k: 'm', c: e.c, s: e.s, b: [textX(e, value), e.y, e.w], md: value };
    }
    const tex = formulaTex(value);
    if (!tex) return null;
    return { k: 'f', c: e.c, s: e.s, x: e.orig?.v.x ?? Math.round(e.at.x * 10) / 10, y: e.y, tex };
  };
  // the class sees the text while it is typed (a short pause between sends)
  useEffect(() => {
    const e = editorRef.current;
    if (!e) return undefined;
    const timer = setTimeout(() => {
      const cur = editorRef.current;
      if (!cur || cur.id !== e.id) return;
      const v = editorObject(cur, cur.value);
      if (v) { commit([{ o: 'put', id: cur.id, z: cur.orig?.z ?? nextZ(), v }]); editorRef.current = { ...cur, sent: true, z: cur.orig?.z ?? objsRef.current?.get(cur.id)?.z }; }
    }, 450);
    return () => clearTimeout(timer);
  }, [editor?.value, editor?.c, editor?.s]); // eslint-disable-line react-hooks/exhaustive-deps
  // A change that arrives after the box was closed (a last "input" from the field as Enter closes it) is dropped:
  // it used to turn the closed editor into a half one and crash the screen (Yoav, 1.1).
  const editValue = (id, value) => { const cur = editorRef.current; if (cur && cur.id === id) setEditor({ ...cur, value }); };
  function finishEditor() {
    const e = editorRef.current;
    if (!e) return;
    setEditor(null);
    const v = editorObject(e, e.value);
    const id = e.id;
    const z = e.orig?.z ?? objsRef.current?.get(id)?.z ?? nextZ();
    const before = e.orig ? [{ o: 'put', id, z: e.orig.z, v: e.orig.v }] : [{ o: 'del', id }];
    if (!v) {
      if (e.kind === 'formula' && e.value.trim() && formulaTex(e.value) === null) showToast(t.formulaBad, { kind: 'error' });
      if (e.orig && e.kind === 'formula' && e.value.trim()) { commit(before); return; }           // a broken formula: keep the old one
      if (e.orig) commit([{ o: 'del', id }], { undo: before, redo: [{ o: 'del', id }] });          // emptied: removed (undo brings it back)
      else if (e.sent) commit([{ o: 'del', id }]);
      return;
    }
    if (e.orig && JSON.stringify(e.orig.v) === JSON.stringify(v)) return;
    const op = { o: 'put', id, z, v };
    commit([op], { undo: before, redo: [op] });
  }

  // a new colour / size applies to what is selected too, and to the text or formula being typed
  const restyle = (patch) => {
    const z0 = camRef.current.z;
    if (editorRef.current) {
      const e = editorRef.current;
      if (patch.c) setEditor({ ...e, c: patch.c });
      if (patch.s) setEditor({ ...editorRef.current, s: toBoard(e.kind === 'formula' ? patch.s * 1.15 : patch.s, z0) });
      return;
    }
    if (!selected.length) return;
    const ops = selected.map((o) => {
      let v = { ...o.v };
      if (patch.c && v.k !== 'i' && !(v.k === 's' && v.h)) v.c = patch.c;
      if (patch.mc && v.k === 's' && v.h) v.c = patch.mc;
      if (patch.w && ['s', 'l', 'r', 'e', 't', 'g', 'x'].includes(v.k) && !v.h) v.w = toBoard(patch.w, z0);
      if (patch.mw && v.k === 's' && v.h) v.w = toBoard(patch.mw, z0);
      if ('f' in patch && ['r', 'e', 't', 'g'].includes(v.k)) { v = { ...v, f: patch.f ?? undefined }; if (!patch.f) delete v.f; }
      if (patch.s && (v.k === 'm' || v.k === 'f')) v.s = toBoard(v.k === 'f' ? patch.s * 1.15 : patch.s, z0);
      return { o: 'put', id: o.id, z: o.z, v };
    });
    commit(ops, { undo: selected.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v })), redo: ops });
  };

  // ---------- pointer input ----------
  const local = (e) => { const r = vp.current.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; };

  // ---------- the laser pointer ----------
  // The class sees a red dot where the teacher points (never the plain cursor). The teacher's screen draws it at once;
  // the path goes out in the usual batches as the '_laser' object (not in undo, not drawn as an object).
  const laserLayer = useRef(null);
  const laserBuf = useRef([]);
  const laserShown = useRef(false);
  const laserMove = (e) => {
    if (ended || !vp.current) return;
    const p = local(e);
    const w = toWorld(camRef.current, p.sx, p.sy);
    laserLayer.current?.add([{ x: w.x, y: w.y, at: performance.now() }]);
    const clock = Date.now();
    const buf = laserBuf.current;
    const prev = buf[buf.length - 1];
    if (prev && clock - prev[2] < 16) return;
    buf.push([w.x, w.y, clock]);
    while (buf.length > 1 && buf[0][2] < clock - LASER_KEEP) buf.shift();
    laserShown.current = true;
    sender.push(item.id, [{ o: 'put', id: LASER_ID, z: -1, v: laserValue(buf, boardIntervalFor(members)) }]);
  };
  const laserOff = () => {
    laserLayer.current?.hide();
    laserBuf.current = [];
    if (!laserShown.current) return;
    laserShown.current = false;
    if (!ended) sender.push(item.id, [{ o: 'put', id: LASER_ID, z: -1, v: LASER_OFF }]);
  };
  const laserOffRef = useRef(laserOff);
  laserOffRef.current = laserOff;
  useEffect(() => { if (tool !== 'laser') laserOffRef.current(); }, [tool]);
  useEffect(() => () => laserOffRef.current(), []);
  // a right-click turns the laser on, and another one goes back to the tool used before it
  const toggleLaser = () => setTool(toolRef.current === 'laser' ? beforeLaser.current : 'laser');
  const onContextMenu = (e) => {
    if (ended || editorRef.current) return; // in a text or formula box the browser's own menu (copy, paste) stays
    if (e.target.closest?.(`.${styles.toolbar}, .${styles.pop}, .${styles.corner}, .${styles.selBar}`)) return;
    e.preventDefault();
    toggleLaser();
    if (toolRef.current === 'laser') laserMove(e);
  };
  const tol = () => 7 / camRef.current.z;

  function startPinch() {
    const [a, b] = [...pointers.current.values()];
    const g = gesture.current;
    if (g?.mode === 'draw') commit([{ o: 'del', id: g.id }]);            // a second finger: it was a pinch, not a line
    if (g?.mode === 'move' || g?.mode === 'resize') commit([...g.origs.entries()].map(([id, o]) => ({ o: 'put', id, z: o.z, v: o.v })));
    setDraft(null); setMarquee(null);
    const c = { sx: (a.sx + b.sx) / 2, sy: (a.sy + b.sy) / 2 };
    gesture.current = { mode: 'pinch', d: Math.hypot(a.sx - b.sx, a.sy - b.sy) || 1, cam: camRef.current, w: toWorld(camRef.current, c.sx, c.sy) };
  }

  function onPointerDown(e) {
    if (!objs) return;
    const wasEditing = Boolean(editorRef.current);
    if (wasEditing) finishEditor();
    if (e.pointerType === 'pen') penSeen.current = true;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    try { vp.current.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    setPop(null);
    if (pointers.current.size === 2) { startPinch(); return; }
    if (pointers.current.size > 2) return;
    const w = toWorld(camRef.current, p.sx, p.sy);
    const panNow = e.button === 1 || tool === 'hand' || spaceDown.current || ended || (e.pointerType === 'touch' && penSeen.current);
    if (panNow) { gesture.current = { mode: 'pan', start: p, cam: camRef.current }; setPanning(true); return; }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (tool === 'laser') { laserMove(e); return; }

    if (tool === 'pen' || tool === 'marker') {
      const id = newId();
      const pts = [];
      addPoint(pts, w.x, w.y, 0);
      const z0 = camRef.current.z;
      const v = tool === 'pen' ? { k: 's', c: ink, w: toBoard(width, z0), p: [...pts] } : { k: 's', c: marker, w: toBoard(markerWidth, z0), p: [...pts], h: 1 };
      commit([{ o: 'put', id, z: nextZ(), v }]);
      gesture.current = { mode: 'draw', id, pts };
    } else if (tool === 'eraser') {
      gesture.current = { mode: 'erase', gone: new Map(), made: new Set() };
      lastErase.current = null;
      eraseAt(w);
    } else if (SHAPE_KEYS.has(tool)) {
      gesture.current = { mode: 'shape', start: w, shift: e.shiftKey };
    } else if (tool === 'text' || tool === 'formula') {
      const hit = pick(list, w.x, w.y, tol(), measure);
      const hitKind = hit?.v.k === 'f' ? 'formula' : hit?.v.k === 'm' ? 'text' : null;
      if (wasEditing && e.pointerType !== 'mouse' && !hitKind) return; // a tap on empty board only finishes the box being typed
      e.preventDefault(); // keeps the browser from moving the focus away from the box that opens now
      if (hitKind) openEditor(hitKind, w, hit);
      else openEditor(tool, w);
    } else if (tool === 'select') {
      const vi = vertexAt(p);
      if (vi >= 0) {
        gesture.current = { mode: 'vertex', id: vertexOf.id, i: vi, orig: vertexOf, moved: false };
        return;
      }
      if (selBox) {
        // a handle on each of the four corners resizes from the opposite corner (Yoav, 1.1)
        const corner = cornerAt(p);
        if (corner) {
          gesture.current = { mode: 'resize', box: selBox, corner, origs: new Map(selected.map((o) => [o.id, o])), start: w };
          return;
        }
      }
      const hit = pick(list, w.x, w.y, tol(), measure);
      if (hit) {
        let ids = sel;
        if (!sel.has(hit.id)) { ids = e.shiftKey ? new Set([...sel, hit.id]) : new Set([hit.id]); setSel(ids); }
        const origs = new Map(list.filter((o) => ids.has(o.id)).map((o) => [o.id, o]));
        gesture.current = { mode: 'move', start: w, origs, moved: false, open: !e.shiftKey && (hit.v.k === 'f' || hit.v.k === 'm') ? hit : null };
      } else {
        if (!e.shiftKey) setSel(new Set());
        gesture.current = { mode: 'marquee', start: w };
      }
    }
  }

  // The eraser keeps its size on the screen: zoomed in, it covers less of the board (Yoav, 31.12).
  // 'object': whatever it touches goes whole. 'part': only the ink it passes over (pen, marker, plain lines).
  function eraseAt(w) {
    const g = gesture.current;
    const r = eraserSize / 2 / camRef.current.z;
    const centres = eraserPath(lastErase.current, w, r);
    lastErase.current = w;
    const ops = [];
    let cur = objsRef.current;
    for (const c of centres) {
      if (eraserMode === 'object') {
        const hit = pick(drawable(cur), c.x, c.y, r, measure);
        if (!hit || g.gone.has(hit.id)) continue;
        g.gone.set(hit.id, hit);
        const op = { o: 'del', id: hit.id };
        ops.push(op); cur = applyOps(cur, [op]);
        continue;
      }
      for (const o of drawable(cur)) {
        const rest = eraseStroke(o.v, c.x, c.y, r);
        if (!rest) continue;
        const step = [{ o: 'del', id: o.id }];
        if (g.made.has(o.id)) g.made.delete(o.id); else g.gone.set(o.id, o);
        for (const v of rest) { const id = newId(); g.made.add(id); step.push({ o: 'put', id, z: o.z, v }); }
        ops.push(...step); cur = applyOps(cur, step);
      }
    }
    if (ops.length) commit(ops);
  }
  const moveRing = (p, show = true) => {
    const el = ringRef.current;
    if (!el) return;
    el.style.display = show ? 'block' : 'none';
    if (show) el.style.transform = `translate(${p.sx - eraserSize / 2}px, ${p.sy - eraserSize / 2}px)`;
  };

  function onPointerMove(e) {
    if (tool === 'laser') laserMove(e);
    if (tool === 'eraser' && !ended && vp.current) moveRing(local(e));
    if (tool === 'select' && vp.current && !gesture.current) {
      // over a corner handle, the pointer shows the resize arrow
      const q = local(e);
      const corner = !editorRef.current && !ended ? cornerAt(q) : null;
      const want = vertexAt(q) >= 0 ? 'vertex' : corner ? (corner[0] === corner[1] ? 'nwse' : 'nesw') : '';
      if ((vp.current.dataset.corner ?? '') !== want) { if (want) vp.current.dataset.corner = want; else delete vp.current.dataset.corner; }
    }
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    if (g.mode === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      const z = clampZoom(g.cam.z * (Math.hypot(a.sx - b.sx, a.sy - b.sy) / g.d));
      const c = { sx: (a.sx + b.sx) / 2, sy: (a.sy + b.sy) / 2 };
      setCam({ x: g.w.x - c.sx / z, y: g.w.y - c.sy / z, z });
      return;
    }
    if (g.mode === 'pan') {
      setCam({ ...g.cam, x: g.cam.x - (p.sx - g.start.sx) / g.cam.z, y: g.cam.y - (p.sy - g.start.sy) / g.cam.z });
      return;
    }
    const w = toWorld(camRef.current, p.sx, p.sy);
    if (g.mode === 'draw') {
      const evs = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      const r = vp.current.getBoundingClientRect();
      const before = g.pts.length;
      for (const ev of evs.length ? evs : [e.nativeEvent]) {
        const q = toWorld(camRef.current, ev.clientX - r.left, ev.clientY - r.top);
        addPoint(g.pts, q.x, q.y, 1.2 / camRef.current.z);
      }
      if (g.pts.length > before) commit([{ o: 'pts', id: g.id, p: g.pts.slice(before) }]);
    } else if (g.mode === 'erase') {
      eraseAt(w);
    } else if (g.mode === 'shape') {
      setDraft([{ id: 'draft', v: shapeOf(g.start, w, e.shiftKey) }]);
    } else if (g.mode === 'move') {
      const dx = w.x - g.start.x; const dy = w.y - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) * camRef.current.z < 3) return;
      g.moved = true;
      commit([...g.origs.values()].map((o) => ({ o: 'put', id: o.id, z: o.z, v: translate(o.v, dx, dy) })));
    } else if (g.mode === 'vertex') {
      g.moved = true;
      commit([{ o: 'put', id: g.id, z: g.orig.z, v: moveVertex(g.orig.v, g.i, w.x, w.y, e.shiftKey ? 0 : 6 / camRef.current.z) }]);
    } else if (g.mode === 'resize') {
      const [cx, cy] = g.corner ?? [1, 1];
      const dirX = cx ? 1 : -1; const dirY = cy ? 1 : -1;
      const min = 12 / camRef.current.z;
      const nw = Math.max(min, g.box.w + dirX * (w.x - g.start.x));
      const keep = e.shiftKey || [...g.origs.values()].some((o) => o.v.k === 'i' || o.v.k === 'f' || o.v.k === 'm');
      const nh = keep ? g.box.h * (nw / g.box.w) : Math.max(min, g.box.h + dirY * (w.y - g.start.y));
      const to = { x: cx ? g.box.x : g.box.x + g.box.w - nw, y: cy ? g.box.y : g.box.y + g.box.h - nh, w: nw, h: nh };
      g.moved = true;
      commit([...g.origs.values()].map((o) => ({ o: 'put', id: o.id, z: o.z, v: rescale(o.v, g.box, to) })));
    } else if (g.mode === 'marquee') {
      setMarquee({ x: Math.min(g.start.x, w.x), y: Math.min(g.start.y, w.y), w: Math.abs(w.x - g.start.x), h: Math.abs(w.y - g.start.y) });
    }
  }

  function shapeOf(a, b, square) {
    const common = { c: ink, w: toBoard(width, camRef.current.z) };
    if (shape === 'line' || shape === 'arrow') {
      return { k: 'l', ...common, a: snapLine(Math.round(a.x), Math.round(a.y), b.x, b.y, square), ...(shape === 'arrow' ? { ar: 1 } : {}) };
    }
    const box = boxFrom(a.x, a.y, b.x, b.y, square);
    if (shape === 'parallelogram' || shape === 'trapezoid') {
      return polygonFrom({ ...common, ...(fill ? { f: fill } : {}) }, (shape === 'parallelogram' ? parallelogram : trapezoid)(box));
    }
    const k = { rect: 'r', ellipse: 'e', triangle: 't', axes: 'x' }[shape];
    return { k, ...common, b: box, ...(fill && k !== 'x' ? { f: fill } : {}) };
  }

  function onPointerUp(e) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.mode === 'pinch') { if (pointers.current.size < 2) gesture.current = null; return; }
    gesture.current = null;
    setPanning(false);
    if (!g) return;
    const p = local(e);
    const w = toWorld(camRef.current, p.sx, p.sy);
    if (g.mode === 'draw') {
      const o = objsRef.current.get(g.id);
      if (o) undoStack.current.push({ undo: [{ o: 'del', id: g.id }], redo: [{ o: 'put', id: g.id, z: o.z, v: o.v }] });
      redoStack.current = []; bump((n) => n + 1);
    } else if (g.mode === 'erase') {
      lastErase.current = null;
      const gone = [...g.gone.values()];
      const made = [...g.made].map((id) => objsRef.current.get(id)).filter(Boolean);
      if (gone.length || made.length) {
        undoStack.current.push({
          undo: [...made.map((o) => ({ o: 'del', id: o.id })), ...gone.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v }))],
          redo: [...gone.map((o) => ({ o: 'del', id: o.id })), ...made.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v }))],
        });
        redoStack.current = []; bump((n) => n + 1);
      }
    } else if (g.mode === 'shape') {
      setDraft(null);
      let v = shapeOf(g.start, w, e.shiftKey);
      const bb = bboxOf(v);
      const tiny = (v.k === 'l' ? Math.hypot(v.a[2] - v.a[0], v.a[3] - v.a[1]) : Math.max(bb.w, bb.h)) * camRef.current.z < 6;
      if (tiny && v.k !== 'x') return;
      if (tiny) v = { ...v, b: [Math.round(w.x - 200), Math.round(w.y - 150), 400, 300] }; // a click makes axes of a usual size
      const id = newId();
      const op = { o: 'put', id, z: nextZ(), v };
      commit([op], { undo: [{ o: 'del', id }], redo: [op] });
    } else if (g.mode === 'vertex') {
      if (!g.moved) return;
      const now = objsRef.current.get(g.id);
      if (now) { undoStack.current.push({ undo: [{ o: 'put', id: g.id, z: g.orig.z, v: g.orig.v }], redo: [{ o: 'put', id: g.id, z: now.z, v: now.v }] }); redoStack.current = []; bump((n) => n + 1); }
    } else if (g.mode === 'move' || g.mode === 'resize') {
      if (!g.moved) {
        // one click on a formula or a text, without dragging it, opens it for editing (Yoav, 1.1: "בכל מצב")
        if (g.mode === 'move' && g.open) { const o = objsRef.current.get(g.open.id); if (o) openEditor(o.v.k === 'f' ? 'formula' : 'text', w, o); }
        return;
      }
      const now = [...g.origs.keys()].map((id) => objsRef.current.get(id)).filter(Boolean);
      undoStack.current.push({ undo: [...g.origs.values()].map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v })), redo: now.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v })) });
      redoStack.current = []; bump((n) => n + 1);
    } else if (g.mode === 'marquee') {
      setMarquee(null);
      const box = { x: Math.min(g.start.x, w.x), y: Math.min(g.start.y, w.y), w: Math.abs(w.x - g.start.x), h: Math.abs(w.y - g.start.y) };
      if (box.w * camRef.current.z < 4 && box.h * camRef.current.z < 4) return;
      const found = inBox(list, box, measure).map((o) => o.id);
      setSel((cur) => new Set([...(e.shiftKey ? cur : []), ...found]));
    }
  }

  function onDoubleClick(e) {
    if (ended || tool !== 'select') return;
    const p = local(e);
    const w = toWorld(camRef.current, p.sx, p.sy);
    const hit = pick(list, w.x, w.y, tol(), measure);
    if (hit?.v.k === 'm') openEditor('text', w, hit);
    else if (hit?.v.k === 'f') openEditor('formula', w, hit);
  }

  // ---------- keys, paste, drop ----------
  const keyRef = useRef({});
  keyRef.current = { undo, redo, removeSel, duplicateSel, setTool, sel, editor, tool, toggleLaser };
  useEffect(() => {
    const down = (e) => {
      const k = keyRef.current;
      if (k.editor || typing(document.activeElement) || ended) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === 'Space') { spaceDown.current = true; return; }
      if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) k.redo(); else k.undo(); return; }
      if (mod && e.code === 'KeyY') { e.preventDefault(); k.redo(); return; }
      if (mod && e.code === 'KeyD') { e.preventDefault(); k.duplicateSel(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && k.sel.size) { e.preventDefault(); k.removeSel(); return; }
      if (e.key === 'Escape') { setSel(new Set()); setPop(null); if (k.tool === 'laser') k.toggleLaser(); return; }
      if (mod || e.altKey) return;
      const letter = { KeyV: 'v', KeyH: 'h', KeyP: 'p', KeyM: 'm', KeyE: 'e', KeyL: 'l', KeyA: 'a', KeyR: 'r', KeyO: 'o', KeyT: 't', KeyF: 'f' }[e.code];
      if (letter) k.setTool(KEYS[letter]);
    };
    const up = (e) => { if (e.code === 'Space') spaceDown.current = false; };
    const paste = (e) => {
      if (keyRef.current.editor || typing(document.activeElement)) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); addImage(file); }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('paste', paste);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('paste', paste); };
  }, [ended, addImage]);

  if (!objs) return <div className={styles.stage}><LoadingState /></div>;

  const z = cam.z;
  const overlay = (
    <>
      {selBox && tool === 'select' && !editor && (
        <>
          <rect x={selBox.x - handlePad / z} y={selBox.y - handlePad / z} width={selBox.w + 2 * handlePad / z} height={selBox.h + 2 * handlePad / z} className={styles.selBox} vectorEffect="non-scaling-stroke" strokeWidth={1.5} />
          {!ended && CORNERS.map(([cx, cy]) => (
            <circle key={`${cx}${cy}`} cx={selBox.x - handlePad / z + cx * (selBox.w + 2 * handlePad / z)} cy={selBox.y - handlePad / z + cy * (selBox.h + 2 * handlePad / z)} r={6 / z}
              className={styles.handle} data-corner={cx === cy ? 'nwse' : 'nesw'} vectorEffect="non-scaling-stroke" strokeWidth={2} />
          ))}
          {verts && verts.map(([vx, vy], i) => (
            <rect key={`v${i}`} x={vx - 5 / z} y={vy - 5 / z} width={10 / z} height={10 / z} transform={`rotate(45 ${vx} ${vy})`}
              className={styles.vertex} vectorEffect="non-scaling-stroke" strokeWidth={2} />
          ))}
        </>
      )}
      {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} className={styles.marquee} vectorEffect="non-scaling-stroke" strokeWidth={1} />}
    </>
  );
  const ShapeIcon = SHAPES.find((s) => s.key === shape)?.icon ?? Square;
  const BgIcon = BG_ICON[bg] ?? Grid3x3;
  const textual = selected.length === 1 && (selected[0].v.k === 'm' || selected[0].v.k === 'f');
  // the palette that the swatch button opens follows the tool
  const swatchPop = ['pen', 'marker', 'eraser'].includes(tool) ? tool : 'style';
  const swatchColor = tool === 'marker' ? marker : ink;
  const ed = editor;
  const edLeft = ed ? ((ed.kind === 'text' ? textX(ed, ed.value) : ed.orig?.v.x ?? ed.at.x) - cam.x) * z : 0;
  const edTop = ed ? (ed.y - cam.y) * z : 0;

  return (
    <div className={styles.stage}>
      <BoardView objs={list} draft={draft} cam={cam} bg={bg} imageUrl={imageUrl} onMeasure={onMeasure} overlay={overlay}
        hidden={editor?.id ?? null} viewportRef={vp} data-tool={tool} data-panning={panning || undefined}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onPointerLeave={() => { moveRing(null, false); if (tool === 'laser') laserOff(); }} onContextMenu={onContextMenu}
        onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }} onAuxClick={(e) => e.preventDefault()}
        onDoubleClick={onDoubleClick} onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) addImage(f); }}
        aria-label={t.name} role="application">
        {ed && (
          <div className={styles.inlineEdit} data-kind={ed.kind} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
            style={{ left: edLeft, top: edTop, width: ed.kind === 'text' ? ed.w * z : undefined }}>
            {ed.kind === 'text'
              ? <BoardTextInput key={ed.id} value={ed.value} fontSize={ed.s} width={ed.w} scale={z} color={ed.c} onChange={(value) => editValue(ed.id, value)} onDone={finishEditor} />
              : (
                <Suspense fallback={<span className={styles.mfWait}>…</span>}>
                  <BoardFormulaInput key={ed.id} initialLatex={ed.value} fontSize={ed.s * z} color={ed.c}
                    onChange={(value) => editValue(ed.id, value)} onDone={finishEditor} />
                </Suspense>
              )}
          </div>
        )}
        <LaserLayer ref={laserLayer} cam={cam} />
        {tool === 'eraser' && !ended && <div ref={ringRef} className={styles.eraserRing} style={{ width: eraserSize, height: eraserSize }} aria-hidden="true" />}
        {!ended && (
          <div className={styles.toolbar} role="toolbar" aria-label={t.name} onPointerDown={(e) => e.stopPropagation()}>
            <Tool icon={MousePointer2} label={t.tools.select} on={tool === 'select'} onClick={() => setTool('select')} />
            <Tool icon={Hand} label={t.tools.hand} on={tool === 'hand'} onClick={() => setTool('hand')} />
            <Tool icon={LaserIcon} label={t.tools.laser} on={tool === 'laser'} onClick={toggleLaser} />
            <span className={styles.sep} />
            <Tool icon={PenLine} label={t.tools.pen} on={tool === 'pen'} dot={ink} onClick={() => toolWithPop('pen')} />
            <Tool icon={Highlighter} label={t.tools.marker} on={tool === 'marker'} dot={marker} dotAlpha={MARKER_ALPHA * 1.6} onClick={() => toolWithPop('marker')} />
            <Tool icon={Eraser} label={t.tools.eraser} on={tool === 'eraser'} onClick={() => toolWithPop('eraser')} />
            <Tool icon={ShapeIcon} label={t.tools.shapes} on={SHAPE_KEYS.has(tool)} onClick={() => { if (!SHAPE_KEYS.has(tool)) setTool(shape); setPop((x) => (x === 'shapes' ? null : 'shapes')); }} />
            <Tool icon={Type} label={t.tools.text} on={tool === 'text'} onClick={() => setTool('text')} />
            <Tool icon={Sigma} label={t.tools.formula} on={tool === 'formula'} onClick={() => setTool('formula')} />
            <Tool icon={ImagePlus} label={t.tools.image} onClick={() => fileRef.current?.click()} />
            <span className={styles.sep} />
            {swatchPop === 'eraser'
              ? <Tool icon={eraserMode === 'part' ? Eraser : Shapes} label={t.eraserMode} on={pop === 'eraser'} onClick={() => setPop((x) => (x === 'eraser' ? null : 'eraser'))} />
              : <Swatch color={swatchColor} label={t.color} on={pop === swatchPop} onClick={() => setPop((x) => (x === swatchPop ? null : swatchPop))} />}
            <span className={styles.sep} />
            <Tool icon={Undo2} label={t.undo} disabled={!undoStack.current.length} onClick={undo} />
            <Tool icon={Redo2} label={t.redo} disabled={!redoStack.current.length} onClick={redo} />
            <Tool icon={BgIcon} label={`${t.bg[bg]} · ${t.bgNext}`} onClick={nextBg} />
            <Tool icon={Trash2} label={t.clear} disabled={!list.length} onClick={() => setAskClear(true)} />
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; addImage(f); }} />
          </div>
        )}
        {pop === 'shapes' && (
          <div className={styles.pop} role="toolbar" aria-label={t.tools.shapes} onPointerDown={(e) => e.stopPropagation()}>
            {SHAPES.map((s) => <Tool key={s.key} icon={s.icon} label={t.tools[s.key]} on={tool === s.key} onClick={() => setTool(s.key)} />)}
          </div>
        )}
        {pop === 'pen' && (
          <div className={styles.pop} aria-label={t.tools.pen} onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
            <span className={styles.popLabel}>{t.colors}</span>
            {INKS.map((x) => <Swatch key={x.c} color={x.c} label={x.name} on={ink === x.c} onClick={() => { setInk(x.c); restyle({ c: x.c }); }} />)}
            <span className={styles.popLabel}>{t.widths}</span>
            {WIDTHS.map((n) => <WidthButton key={n} n={n} on={width === n} color={ink} onClick={() => { setWidth(n); restyle({ w: n }); }} />)}
          </div>
        )}
        {pop === 'marker' && (
          <div className={styles.pop} aria-label={t.tools.marker} onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
            <span className={styles.popLabel}>{t.colors}</span>
            {MARKERS.map((x) => <Swatch key={x.c} color={x.c} label={x.name} on={marker === x.c} onClick={() => { setMarker(x.c); restyle({ mc: x.c }); }} />)}
            <span className={styles.popLabel}>{t.widths}</span>
            {MARKER_WIDTHS.map((n) => <WidthButton key={n} n={n} on={markerWidth === n} color={marker} alpha={MARKER_ALPHA} onClick={() => { setMarkerWidth(n); restyle({ mw: n }); }} />)}
          </div>
        )}
        {pop === 'eraser' && (
          <div className={styles.pop} aria-label={t.tools.eraser} onPointerDown={(e) => e.stopPropagation()}>
            <span className={styles.popLabel}>{t.eraserMode}</span>
            <Tool icon={Eraser} label={t.erasePart} on={eraserMode === 'part'} onClick={() => setEraserMode('part')} />
            <Tool icon={Shapes} label={t.eraseObject} on={eraserMode === 'object'} onClick={() => setEraserMode('object')} />
            <span className={styles.popLabel}>{t.eraserSizes}</span>
            {ERASER_SIZES.map((n, i) => (
              <button key={n} type="button" className={styles.tool} aria-pressed={eraserSize === n} aria-label={t.eraserSize(i + 1)} title={t.eraserSize(i + 1)} onClick={() => setEraserSize(n)}>
                <span className={styles.eraserDot} style={{ width: Math.min(32, 6 + n * 0.36), height: Math.min(32, 6 + n * 0.36) }} />
              </button>
            ))}
          </div>
        )}
        {pop === 'style' && (
          <div className={styles.pop} onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
            <span className={styles.popLabel}>{t.colors}</span>
            {INKS.map((x) => <Swatch key={x.c} color={x.c} label={x.name} on={(ed?.c ?? ink) === x.c} onClick={() => { setInk(x.c); restyle({ c: x.c }); }} />)}
            {(SHAPE_KEYS.has(tool) || tool === 'select') && (
              <>
                <span className={styles.popLabel}>{t.widths}</span>
                {WIDTHS.map((n) => <WidthButton key={n} n={n} on={width === n} color={ink} onClick={() => { setWidth(n); restyle({ w: n }); }} />)}
                <span className={styles.popLabel}>{t.fill}</span>
                {FILLS.map((f) => <Swatch key={f ?? 'none'} color={f ?? '#ffffff'} empty={!f} label={f ? t.fill : t.noFill} on={fill === f} onClick={() => { setFill(f); restyle({ f }); }} />)}
              </>
            )}
            {(tool === 'text' || tool === 'formula' || tool === 'select') && (
              <>
                <span className={styles.popLabel}>{t.sizes}</span>
                {TEXT_SIZES.map((n) => (
                  <button key={n} type="button" className={styles.tool} aria-pressed={textSize === n} aria-label={`${n}`} onClick={() => { setTextSize(n); restyle({ s: n }); }}>
                    <span style={{ fontSize: Math.round(n * 0.55), fontWeight: 600 }}>א</span>
                  </button>
                ))}
              </>
            )}
          </div>
        )}
        {selBox && tool === 'select' && !ended && !gesture.current && !ed && (
          <div className={styles.selBar} style={{ left: (selBox.x + selBox.w / 2 - cam.x) * z, top: Math.max(56, (selBox.y - cam.y) * z - handlePad - 8) }}
            onPointerDown={(e) => e.stopPropagation()}>
            {textual && <IconButton icon={Pencil} label={t.edit} onClick={() => openEditor(selected[0].v.k === 'm' ? 'text' : 'formula', { x: 0, y: 0 }, selected[0])} />}
            <IconButton icon={CopyPlus} label={t.dup} onClick={duplicateSel} />
            <IconButton icon={BringToFront} label={t.front} onClick={frontSel} />
            <IconButton icon={Trash2} label={t.del} onClick={removeSel} />
          </div>
        )}
        <div className={`${styles.corner} ${styles.cornerEnd}`} onPointerDown={(e) => e.stopPropagation()}>
          <IconButton icon={ZoomOut} label={t.zoomOut} onClick={() => zoomBy(1 / 1.25)} />
          <button type="button" className={styles.zoomText} onClick={() => setCam(zoomAt(cam, size.w / 2, size.h / 2, 1))} title={t.zoomReset}>{Math.round(z * 100)}%</button>
          <IconButton icon={ZoomIn} label={t.zoomIn} onClick={() => zoomBy(1.25)} />
          <IconButton icon={Scan} label={t.fitAll} disabled={!list.length} onClick={fitAll} />
        </div>
      </BoardView>
      <ConfirmDialog open={askClear} danger title={t.clearTitle} body={t.clearBody} confirmLabel={t.clear} onCancel={() => setAskClear(false)} onConfirm={clearAll} />
    </div>
  );
}

function Tool({ icon: Icon, label, on = false, dot = null, dotAlpha = 1, ...rest }) {
  const tip = useTooltip(label, { disabled: rest.disabled, rest });
  return (
    <button type="button" className={styles.tool} aria-label={label} aria-pressed={on} {...rest} {...tip.triggerProps}>
      <Icon size={20} aria-hidden="true" />
      {dot && <span className={styles.toolDot} style={{ background: dot, opacity: Math.min(1, dotAlpha) }} aria-hidden="true" />}
      {tip.node}
    </button>
  );
}

function Swatch({ color, label, on, empty = false, ...rest }) {
  const tip = useTooltip(label, { rest });
  return (
    <button type="button" className={styles.swatch} style={{ background: color }} aria-label={label} aria-pressed={on} {...rest} {...tip.triggerProps}>
      {empty && <X size={16} aria-hidden="true" style={{ color: '#8d99ae' }} />}
      {tip.node}
    </button>
  );
}

// a width shown at its real size on the screen (large marker widths are drawn smaller, to fit the button)
function WidthButton({ n, on, color, alpha = 1, onClick }) {
  const d = Math.min(30, n <= 14 ? n + 3 : 6 + n * 0.5);
  return (
    <button type="button" className={styles.tool} aria-pressed={on} aria-label={t.width(n)} title={t.width(n)} onClick={onClick}>
      <span className={styles.widthDot} style={{ width: d, height: d, color, opacity: alpha }} />
    </button>
  );
}

// Text typed straight onto the board: the words show at the board's size and colour as they are typed.
// It is laid out in board units and scaled like the board itself, so the words look exactly the same while typing and
// after the box closes, at any zoom (Yoav, 1.1: "צריך להישאר"). Like Miro/IDROO: Enter finishes, Shift+Enter starts a
// new line; Escape also finishes, and so does a click elsewhere on the board.
function BoardTextInput({ value, fontSize, width, scale, color, onChange, onDone }) {
  const ref = useRef(null);
  const [h, setH] = useState(0);
  useEffect(() => {
    const focus = () => { const el = ref.current; if (el && document.activeElement !== el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } };
    focus();
    const raf = requestAnimationFrame(focus); // the opening click can move the focus after the box opens
    return () => cancelAnimationFrame(raf);
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
    setH(el.scrollHeight);
  }, [value, fontSize, width]);
  return (
    <div className={styles.textScaled} style={{ height: h * scale }}>
      <textarea ref={ref} className={styles.textInput} value={value} dir="auto" rows={1} placeholder={t.textHere} aria-label={t.tools.text}
        style={{ fontSize, width, color, textAlign: startsLtr(value) ? 'left' : 'right', transform: `scale(${scale})` }}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); onDone(); }
        }} />
    </div>
  );
}
