import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BringToFront, Circle, CopyPlus, Eraser, Grid3x3, Grip, Hand, Highlighter, ImagePlus, Minus, MousePointer2, MoveUpRight, PenLine,
  Pencil, Redo2, Scan, Sigma, Square, SquareDashed, Trash2, Triangle, Type, Undo2, ZoomIn, ZoomOut, Axis3d, Check, X,
} from 'lucide-react';
import IconButton from '../../../components/ui/IconButton';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import MarkdownField from '../../../components/markdown/MarkdownField';
import { LoadingState } from '../../../components/ui/States';
import { showToast } from '../../../components/ui/Toast';
import { useTooltip } from '../../../components/ui/Tooltip';
import { fetchBoard, makeBoardImage, pushBoard, signBoardImages, uploadBoardImage } from '../liveApi';
import { boardIntervalFor, createSender } from '../liveSync';
import BoardView from './BoardView';
import {
  BG_ID, FILLS, INKS, MARKERS, TEXT_SIZES, VIEW_ID, WIDTHS, addPoint, applyOps, bboxOf, boxFrom, chunkOps, clampZoom, drawable, fitRect,
  fromList, imagePathOk, inBox, mergeOps, newId, pick, placeImage, rescale, sameView, snapLine, toWorld, topZ, translate, unionBox,
  viewOf, visibleRect, zoomAt,
} from './boardModel';
import { liveBoard as t } from '../../../i18n/he';
import styles from './board.module.css';

const MathPanel = lazy(() => import('../../../components/markdown/math/MathPanel'));

const SHAPES = [
  { key: 'line', icon: Minus }, { key: 'arrow', icon: MoveUpRight }, { key: 'rect', icon: Square },
  { key: 'ellipse', icon: Circle }, { key: 'triangle', icon: Triangle }, { key: 'axes', icon: Axis3d },
];
const SHAPE_KEYS = new Set(SHAPES.map((s) => s.key));
const KEYS = { v: 'select', h: 'hand', p: 'pen', m: 'marker', e: 'eraser', l: 'line', a: 'arrow', r: 'rect', o: 'ellipse', t: 'text', f: 'formula' };
const BGS = ['grid', 'dots', 'plain'];
const BG_ICON = { grid: Grid3x3, dots: Grip, plain: SquareDashed };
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
  const [shape, setShape] = useState('rect');
  const [ink, setInk] = useState(INKS[0].c);
  const [marker, setMarker] = useState(MARKERS[0].c);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [fill, setFill] = useState(null);
  const [textSize, setTextSize] = useState(TEXT_SIZES[1]);
  const [pop, setPop] = useState(null);          // 'style' | 'shapes' | null
  const [sel, setSel] = useState(() => new Set());
  const [draft, setDraft] = useState(null);      // [{ id, v }] being drawn (shapes), not sent yet
  const [marquee, setMarquee] = useState(null);
  const [editor, setEditor] = useState(null);    // { kind: 'text'|'formula', id, at, value }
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
  const setTool = (k) => { setToolState(k); setPop(null); if (k !== 'select') setSel(new Set()); if (SHAPE_KEYS.has(k)) setShape(k); };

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

  // wheel: pan; Ctrl/⌘ + wheel (and a trackpad pinch): zoom at the pointer
  useEffect(() => {
    const el = vp.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const c = camRef.current;
      if (e.ctrlKey || e.metaKey) setCam(zoomAt(c, e.clientX - r.left, e.clientY - r.top, c.z * Math.exp(-e.deltaY * 0.0022)));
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

  // ---------- text and formulas ----------
  const openEditor = (kind, at, o = null) => {
    setEditor({ kind, id: o?.id ?? null, at, value: o ? (kind === 'text' ? o.v.md ?? '' : o.v.tex ?? '') : '', orig: o });
  };
  // a new text box ends where the teacher clicked (Hebrew is written from the right); its words hug that side
  const textBox = (at) => {
    const w = Math.round(Math.max(240, Math.min(640, (size.w * 0.45) / camRef.current.z)));
    return [Math.round(at.x - w), Math.round(at.y - textSize * 0.7), w];
  };
  const saveEditor = (value) => {
    const e = editor;
    setEditor(null);
    if (!e) return;
    const text = (value ?? '').trim();
    if (!text) {
      if (e.orig) commit([{ o: 'del', id: e.id }], { undo: [{ o: 'put', id: e.id, z: e.orig.z, v: e.orig.v }], redo: [{ o: 'del', id: e.id }] });
      return;
    }
    const base = e.orig?.v;
    const v = e.kind === 'text'
      ? { k: 'm', c: base?.c ?? ink, s: base?.s ?? textSize, b: base?.b ?? textBox(e.at), md: value }
      : { k: 'f', c: base?.c ?? ink, s: base?.s ?? Math.round(textSize * 1.15), x: base?.x ?? Math.round(e.at.x), y: base?.y ?? Math.round(e.at.y), tex: text };
    const id = e.id ?? newId();
    const op = { o: 'put', id, z: e.orig?.z ?? nextZ(), v };
    commit([op], { undo: [e.orig ? { o: 'put', id, z: e.orig.z, v: e.orig.v } : { o: 'del', id }], redo: [op] });
  };

  // a new colour / size applies to what is selected too
  const restyle = (patch) => {
    if (!selected.length) return;
    const ops = selected.map((o) => {
      let v = { ...o.v };
      if (patch.c && v.k !== 'i' && !(v.k === 's' && v.h)) v.c = patch.c;
      if (patch.mc && v.k === 's' && v.h) v.c = patch.mc;
      if (patch.w && ['s', 'l', 'r', 'e', 't', 'x'].includes(v.k) && !v.h) v.w = patch.w;
      if ('f' in patch && ['r', 'e', 't'].includes(v.k)) { v = { ...v, f: patch.f ?? undefined }; if (!patch.f) delete v.f; }
      if (patch.s && (v.k === 'm' || v.k === 'f')) v.s = v.k === 'f' ? Math.round(patch.s * 1.15) : patch.s;
      return { o: 'put', id: o.id, z: o.z, v };
    });
    commit(ops, { undo: selected.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v })), redo: ops });
  };

  // ---------- pointer input ----------
  const local = (e) => { const r = vp.current.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; };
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
    if (!objs || editor) return;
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

    if (tool === 'pen' || tool === 'marker') {
      const id = newId();
      const pts = [];
      addPoint(pts, w.x, w.y, 0);
      const v = tool === 'pen' ? { k: 's', c: ink, w: width, p: [...pts] } : { k: 's', c: marker, w: width * 3 + 10, p: [...pts], h: 1 };
      commit([{ o: 'put', id, z: nextZ(), v }]);
      gesture.current = { mode: 'draw', id, pts };
    } else if (tool === 'eraser') {
      gesture.current = { mode: 'erase', gone: new Map() };
      eraseAt(w);
    } else if (SHAPE_KEYS.has(tool)) {
      gesture.current = { mode: 'shape', start: w, shift: e.shiftKey };
    } else if (tool === 'text' || tool === 'formula') {
      const hit = pick(list, w.x, w.y, tol(), measure);
      if (hit && ((tool === 'text' && hit.v.k === 'm') || (tool === 'formula' && hit.v.k === 'f'))) openEditor(tool, w, hit);
      else openEditor(tool, w);
    } else if (tool === 'select') {
      if (selBox) {
        const hx = (selBox.x + selBox.w - camRef.current.x) * camRef.current.z; const hy = (selBox.y + selBox.h - camRef.current.y) * camRef.current.z;
        if (Math.hypot(p.sx - hx, p.sy - hy) < 16) {
          gesture.current = { mode: 'resize', box: selBox, origs: new Map(selected.map((o) => [o.id, o])), start: w };
          return;
        }
      }
      const hit = pick(list, w.x, w.y, tol(), measure);
      if (hit) {
        let ids = sel;
        if (!sel.has(hit.id)) { ids = e.shiftKey ? new Set([...sel, hit.id]) : new Set([hit.id]); setSel(ids); }
        const origs = new Map(list.filter((o) => ids.has(o.id)).map((o) => [o.id, o]));
        gesture.current = { mode: 'move', start: w, origs, moved: false };
      } else {
        if (!e.shiftKey) setSel(new Set());
        gesture.current = { mode: 'marquee', start: w };
      }
    }
  }

  function eraseAt(w) {
    const g = gesture.current;
    const hit = pick(drawable(objsRef.current), w.x, w.y, Math.max(tol(), 10 / camRef.current.z), measure);
    if (!hit || g.gone.has(hit.id)) return;
    g.gone.set(hit.id, hit);
    commit([{ o: 'del', id: hit.id }]);
  }

  function onPointerMove(e) {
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
    } else if (g.mode === 'resize') {
      const nw = Math.max(12 / camRef.current.z, g.box.w + (w.x - g.start.x));
      const keep = e.shiftKey || [...g.origs.values()].some((o) => o.v.k === 'i' || o.v.k === 'f' || o.v.k === 'm');
      const nh = keep ? g.box.h * (nw / g.box.w) : Math.max(12 / camRef.current.z, g.box.h + (w.y - g.start.y));
      const to = { x: g.box.x, y: g.box.y, w: nw, h: nh };
      g.moved = true;
      commit([...g.origs.values()].map((o) => ({ o: 'put', id: o.id, z: o.z, v: rescale(o.v, g.box, to) })));
    } else if (g.mode === 'marquee') {
      setMarquee({ x: Math.min(g.start.x, w.x), y: Math.min(g.start.y, w.y), w: Math.abs(w.x - g.start.x), h: Math.abs(w.y - g.start.y) });
    }
  }

  function shapeOf(a, b, square) {
    const common = { c: ink, w: width };
    if (shape === 'line' || shape === 'arrow') {
      return { k: 'l', ...common, a: snapLine(Math.round(a.x), Math.round(a.y), b.x, b.y, square), ...(shape === 'arrow' ? { ar: 1 } : {}) };
    }
    const k = { rect: 'r', ellipse: 'e', triangle: 't', axes: 'x' }[shape];
    return { k, ...common, b: boxFrom(a.x, a.y, b.x, b.y, square), ...(fill && k !== 'x' ? { f: fill } : {}) };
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
      const gone = [...g.gone.values()];
      if (gone.length) { undoStack.current.push({ undo: gone.map((o) => ({ o: 'put', id: o.id, z: o.z, v: o.v })), redo: gone.map((o) => ({ o: 'del', id: o.id })) }); redoStack.current = []; bump((n) => n + 1); }
    } else if (g.mode === 'shape') {
      setDraft(null);
      let v = shapeOf(g.start, w, e.shiftKey);
      const tiny = (v.k === 'l' ? Math.hypot(v.a[2] - v.a[0], v.a[3] - v.a[1]) : Math.max(v.b[2], v.b[3])) * camRef.current.z < 6;
      if (tiny && v.k !== 'x') return;
      if (tiny) v = { ...v, b: [Math.round(w.x - 200), Math.round(w.y - 150), 400, 300] }; // a click makes axes of a usual size
      const id = newId();
      const op = { o: 'put', id, z: nextZ(), v };
      commit([op], { undo: [{ o: 'del', id }], redo: [op] });
    } else if (g.mode === 'move' || g.mode === 'resize') {
      if (!g.moved) return;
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
  keyRef.current = { undo, redo, removeSel, duplicateSel, setTool, sel, editor };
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
      if (e.key === 'Escape') { setSel(new Set()); setPop(null); return; }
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
      {selBox && tool === 'select' && (
        <>
          <rect x={selBox.x - 4 / z} y={selBox.y - 4 / z} width={selBox.w + 8 / z} height={selBox.h + 8 / z} className={styles.selBox} vectorEffect="non-scaling-stroke" strokeWidth={1.5} />
          {!ended && <circle cx={selBox.x + selBox.w} cy={selBox.y + selBox.h} r={7 / z} className={styles.handle} vectorEffect="non-scaling-stroke" strokeWidth={2} />}
        </>
      )}
      {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} className={styles.marquee} vectorEffect="non-scaling-stroke" strokeWidth={1} />}
    </>
  );
  const ShapeIcon = SHAPES.find((s) => s.key === shape)?.icon ?? Square;
  const BgIcon = BG_ICON[bg] ?? Grid3x3;
  const shownInk = tool === 'marker' ? marker : ink;
  const textual = selected.length === 1 && (selected[0].v.k === 'm' || selected[0].v.k === 'f');

  return (
    <div className={styles.stage}>
      <BoardView objs={list} draft={draft} cam={cam} bg={bg} imageUrl={imageUrl} onMeasure={onMeasure} overlay={overlay}
        hidden={editor?.id ?? null} viewportRef={vp} data-tool={tool} data-panning={panning || undefined}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick} onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) addImage(f); }}
        aria-label={t.name} role="application">
        {!ended && (
          <div className={styles.toolbar} role="toolbar" aria-label={t.name} onPointerDown={(e) => e.stopPropagation()}>
            <Tool icon={MousePointer2} label={t.tools.select} on={tool === 'select'} onClick={() => setTool('select')} />
            <Tool icon={Hand} label={t.tools.hand} on={tool === 'hand'} onClick={() => setTool('hand')} />
            <span className={styles.sep} />
            <Tool icon={PenLine} label={t.tools.pen} on={tool === 'pen'} onClick={() => setTool('pen')} />
            <Tool icon={Highlighter} label={t.tools.marker} on={tool === 'marker'} onClick={() => setTool('marker')} />
            <Tool icon={Eraser} label={t.tools.eraser} on={tool === 'eraser'} onClick={() => setTool('eraser')} />
            <Tool icon={ShapeIcon} label={t.tools.shapes} on={SHAPE_KEYS.has(tool)} onClick={() => { if (!SHAPE_KEYS.has(tool)) setTool(shape); setPop((x) => (x === 'shapes' ? null : 'shapes')); }} />
            <Tool icon={Type} label={t.tools.text} on={tool === 'text'} onClick={() => setTool('text')} />
            <Tool icon={Sigma} label={t.tools.formula} on={tool === 'formula'} onClick={() => setTool('formula')} />
            <Tool icon={ImagePlus} label={t.tools.image} onClick={() => fileRef.current?.click()} />
            <span className={styles.sep} />
            <Swatch color={shownInk} label={t.color} on={pop === 'style'} onClick={() => setPop((x) => (x === 'style' ? null : 'style'))} />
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
        {pop === 'style' && (
          <div className={styles.pop} onPointerDown={(e) => e.stopPropagation()}>
            <span className={styles.popLabel}>{t.colors}</span>
            {(tool === 'marker' ? MARKERS : INKS).map((x) => (
              <Swatch key={x.c} color={x.c} label={x.name} on={(tool === 'marker' ? marker : ink) === x.c}
                onClick={() => { if (tool === 'marker') { setMarker(x.c); restyle({ mc: x.c }); } else { setInk(x.c); restyle({ c: x.c }); } }} />
            ))}
            <span className={styles.popLabel}>{t.widths}</span>
            {WIDTHS.map((n) => (
              <button key={n} type="button" className={styles.tool} aria-pressed={width === n} aria-label={t.width(n)} title={t.width(n)}
                onClick={() => { setWidth(n); restyle({ w: n }); }}>
                <span className={styles.widthDot} style={{ width: n + 3, height: n + 3, color: shownInk }} />
              </button>
            ))}
            {(SHAPE_KEYS.has(tool) || tool === 'select') && (
              <>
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
        {selBox && tool === 'select' && !ended && !gesture.current && (
          <div className={styles.selBar} style={{ left: (selBox.x + selBox.w / 2 - cam.x) * z, top: Math.max(56, (selBox.y - cam.y) * z - 10) }}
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
        {editor && (
          <div className={styles.editor} onPointerDown={(e) => e.stopPropagation()}>
            {editor.kind === 'text'
              ? <TextEditor initial={editor.value} onSave={saveEditor} onCancel={() => setEditor(null)} />
              : (
                <Suspense fallback={<LoadingState />}>
                  <MathPanel initialLatex={editor.value} isEdit={Boolean(editor.id)} insertLabel={t.toBoard} noKind onApply={(latex) => saveEditor(latex)} onCancel={() => setEditor(null)} />
                </Suspense>
              )}
          </div>
        )}
      </BoardView>
      <ConfirmDialog open={askClear} danger title={t.clearTitle} body={t.clearBody} confirmLabel={t.clear} onCancel={() => setAskClear(false)} onConfirm={clearAll} />
    </div>
  );
}

function Tool({ icon: Icon, label, on = false, ...rest }) {
  const tip = useTooltip(label, { disabled: rest.disabled, rest });
  return (
    <button type="button" className={styles.tool} aria-label={label} aria-pressed={on} {...rest} {...tip.triggerProps}>
      <Icon size={20} aria-hidden="true" />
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

function TextEditor({ initial, onSave, onCancel }) {
  const [value, setValue] = useState(initial ?? '');
  return (
    <>
      <MarkdownField label={t.tools.text} value={value} onChange={(e) => setValue(e.target.value)} rows={3} autoGrow maxRows={10}
        placeholder={t.textPh} autoFocus variant="compact" />
      <div className={styles.editorActions}>
        <IconButton icon={Check} variant="primary" label={t.save} onClick={() => onSave(value)} />
        <IconButton icon={X} label={t.cancel} onClick={onCancel} />
      </div>
    </>
  );
}
