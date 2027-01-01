import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import { ImageIcon } from 'lucide-react';
import Markdown from '../../../components/markdown/Markdown';
import 'katex/dist/katex.min.css';
import '../../../components/markdown/mathUpright.css';
import { MARKER_ALPHA, polyOf, startsLtr, strokePath, triangle } from './boardModel';
import styles from './board.module.css';

// Draws the board: an infinite plane seen through a camera { x, y, z }. Every object is its own element, in drawing
// order, so strokes, shapes, text, formulas and images stack exactly as they were made. The paper stays light in dark
// mode too (like a real whiteboard), so the ink colours read the same for everyone.
//   objs: [{ id, v }] in order · draft: objects being drawn now (on top) · reveal: id -> points to show (students see a
//   stroke being written) · hidden: id not drawn (being edited) · imageUrl(path) -> url | null
//   onMeasure(id, {w, h}): text and formula sizes in world units (for picking and the selection box)
//   overlay: SVG in world units drawn on top (selection, marquee) · smooth: the camera glides (students following)
export default function BoardView({ objs, draft = null, cam, bg = 'grid', reveal = null, hidden = null, imageUrl, onMeasure, overlay = null,
  smooth = false, viewportRef = null, className = '', children, ...rest }) {
  const world = { transform: `translate(${-cam.x * cam.z}px, ${-cam.y * cam.z}px) scale(${cam.z})` };
  return (
    <div className={`${styles.viewport} ${className}`} ref={viewportRef} {...rest}>
      <Paper cam={cam} bg={bg} />
      <div className={styles.world} style={world} data-smooth={smooth || undefined}>
        {objs.map((o) => (o.id === hidden ? null : <Obj key={o.id} id={o.id} v={o.v} reveal={reveal?.get(o.id)} imageUrl={imageUrl} onMeasure={onMeasure} />))}
        {draft?.map((o) => <Obj key={`d-${o.id}`} id={o.id} v={o.v} imageUrl={imageUrl} />)}
        {overlay && <svg className={styles.svg} width="1" height="1" aria-hidden="true">{overlay}</svg>}
      </div>
      {children}
    </div>
  );
}

// grid / dots that follow the camera; their spacing doubles or halves so it always stays 18–72 screen pixels
function Paper({ cam, bg }) {
  if (bg === 'plain') return null;
  let step = 40;
  while (step * cam.z < 18) step *= 2;
  while (step * cam.z > 72) step /= 2;
  const s = step * cam.z;
  const ox = -((cam.x * cam.z) % s); const oy = -((cam.y * cam.z) % s);
  const id = `paper-${bg}`;
  return (
    <svg className={styles.paper} aria-hidden="true">
      <defs>
        <pattern id={id} width={s} height={s} patternUnits="userSpaceOnUse" x={ox} y={oy}>
          {bg === 'dots'
            ? <circle cx={s / 2} cy={s / 2} r={1.3} className={styles.dot} />
            : <path d={`M ${s} 0 L 0 0 0 ${s}`} className={styles.gridLine} />}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

const Obj = memo(function Obj({ id, v, reveal, imageUrl, onMeasure }) {
  switch (v.k) {
    case 's': return <Stroke v={v} reveal={reveal} />;
    case 'l': return <Line v={v} />;
    case 'r': case 'e': case 't': case 'g': return <Shape v={v} />;
    case 'x': return <Axes v={v} />;
    case 'm': return <Text id={id} v={v} onMeasure={onMeasure} />;
    case 'f': return <Formula id={id} v={v} onMeasure={onMeasure} />;
    case 'i': return <Picture v={v} imageUrl={imageUrl} />;
    default: return null;
  }
});

function Stroke({ v, reveal }) {
  const p = reveal != null && reveal < (v.p?.length ?? 0) ? v.p.slice(0, Math.max(2, reveal - (reveal % 2))) : v.p;
  return (
    <svg className={styles.svg} width="1" height="1" aria-hidden="true" data-marker={v.h ? '' : undefined}>
      <path d={strokePath(p)} stroke={v.c} strokeWidth={v.w ?? 4} fill="none" strokeLinecap="round" strokeLinejoin="round"
        strokeOpacity={v.h ? MARKER_ALPHA : 1} />
    </svg>
  );
}

function arrowHead(x1, y1, x2, y2, w) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const len = 10 + w * 2.2; const spread = 0.42;
  const p1 = [x2 - len * Math.cos(a - spread), y2 - len * Math.sin(a - spread)];
  const p2 = [x2 - len * Math.cos(a + spread), y2 - len * Math.sin(a + spread)];
  return `M${p1[0]} ${p1[1]}L${x2} ${y2}L${p2[0]} ${p2[1]}Z`;
}

function Line({ v }) {
  const [x1, y1, x2, y2] = v.a;
  const w = v.w ?? 4;
  return (
    <svg className={styles.svg} width="1" height="1" aria-hidden="true">
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={v.c} strokeWidth={w} strokeLinecap="round" />
      {v.ar ? <path d={arrowHead(x1, y1, x2, y2, w)} fill={v.c} stroke={v.c} strokeWidth={w * 0.6} strokeLinejoin="round" /> : null}
    </svg>
  );
}

function Shape({ v }) {
  const [x, y, w, h] = v.b ?? [0, 0, 0, 0];
  // a rectangle and a polygon (parallelogram, trapezoid, dragged corners) have sharp corners (Yoav, 1.1)
  const common = { stroke: v.c, strokeWidth: v.w ?? 4, fill: v.f ?? 'none', strokeLinejoin: v.k === 'r' || v.k === 'g' ? 'miter' : 'round', strokeMiterlimit: 6 };
  return (
    <svg className={styles.svg} width="1" height="1" aria-hidden="true">
      {v.k === 'r' && <rect x={x} y={y} width={w} height={h} {...common} />}
      {v.k === 'e' && <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...common} />}
      {v.k === 't' && <polygon points={triangle(v.b).map((p) => p.join(',')).join(' ')} {...common} />}
      {v.k === 'g' && <polygon points={(polyOf(v) ?? []).map((p) => p.join(',')).join(' ')} {...common} />}
    </svg>
  );
}

// x and y axes through the middle of the box, with arrows and ticks every 40 units
function Axes({ v }) {
  const [x, y, w, h] = v.b;
  const sw = Math.max(1.5, (v.w ?? 4) * 0.6);
  const cx = x + w / 2; const cy = y + h / 2;
  // no tick under an arrowhead; the labels sit beside the arrow tips, clear of the heads (Yoav, 1.1)
  const head = 10 + sw * 2.2; const half = head * Math.sin(0.42);
  const ticks = [];
  for (let t = 40; t < w / 2 - head - 6; t += 40) ticks.push(`M${cx + t} ${cy - 5}v10`);
  for (let t = 40; t < w / 2 - 12; t += 40) ticks.push(`M${cx - t} ${cy - 5}v10`);
  for (let t = 40; t < h / 2 - head - 6; t += 40) ticks.push(`M${cx - 5} ${cy - t}h10`);
  for (let t = 40; t < h / 2 - 12; t += 40) ticks.push(`M${cx - 5} ${cy + t}h10`);
  return (
    <svg className={styles.svg} width="1" height="1" aria-hidden="true">
      <g stroke={v.c} strokeWidth={sw} strokeLinecap="round">
        <line x1={x} y1={cy} x2={x + w} y2={cy} />
        <line x1={cx} y1={y + h} x2={cx} y2={y} />
        <path d={ticks.join('')} />
      </g>
      <path d={arrowHead(x, cy, x + w, cy, sw)} fill={v.c} />
      <path d={arrowHead(cx, y + h, cx, y, sw)} fill={v.c} />
      <text x={x + w - head / 2} y={cy + half + 18} className={styles.axisLabel} fill={v.c} textAnchor="middle">x</text>
      <text x={cx + half + 8} y={y + head - 2} className={styles.axisLabel} fill={v.c} textAnchor="start">y</text>
    </svg>
  );
}

function useMeasure(id, onMeasure, inner = false) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !onMeasure) return undefined;
    const report = () => onMeasure(id, inner ? { dx: el.offsetLeft, w: el.offsetWidth, h: el.offsetHeight } : { w: el.offsetWidth, h: el.offsetHeight });
    report();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [id, onMeasure, inner]);
  return ref;
}

// A text box is `w` wide; its words hug the start side (right for Hebrew), and the measured box is the words' own box
// (dx = where they start inside it), so selecting and erasing follow what is seen.
function Text({ id, v, onMeasure }) {
  const ref = useMeasure(id, onMeasure, true);
  const [x, y, w] = v.b;
  const ltr = startsLtr(v.md); // the box sits and aligns like the typing box did; each line reads in its own direction, as it did there
  return (
    <div className={styles.text} dir={ltr ? 'ltr' : 'rtl'} style={{ left: x, top: y, width: w, fontSize: v.s ?? 26, color: v.c, textAlign: ltr ? 'left' : 'right' }}>
      <div ref={ref} className={styles.textInner}><Markdown>{v.md ?? ''}</Markdown></div>
    </div>
  );
}

function Formula({ id, v, onMeasure }) {
  const ref = useMeasure(id, onMeasure);
  const html = useMemo(() => {
    // full-size fractions and limits, as typed in the formula editor (MathLive shows them that way)
    try { return katex.renderToString(`\\displaystyle ${v.tex ?? ''}`, { throwOnError: false, strict: 'ignore', displayMode: false }); } catch { return ''; }
  }, [v.tex]);
  return <div ref={ref} className={styles.formula} dir="ltr" style={{ left: v.x, top: v.y, fontSize: v.s ?? 30, color: v.c }} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Picture({ v, imageUrl }) {
  const [x, y, w, h] = v.b;
  const url = imageUrl?.(v.src);
  return (
    <div className={styles.image} style={{ left: x, top: y, width: w, height: h }}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className={styles.imageWait}><ImageIcon size={28} aria-hidden="true" /></span>}
    </div>
  );
}

// The points of strokes that arrive in a batch are drawn gradually until the next batch is due (the time since the
// stroke's previous batch, 150 ms to 1.2 s), so a student sees the teacher's hand write instead of chunks appearing.
// Returns a Map id -> points shown so far (only for strokes still being revealed).
export function useReveal(objs) {
  const known = useRef(new Map());    // id -> { n: points known, at: when they arrived }
  const moving = useRef(new Map());   // id -> { from, to, at, ms }
  const raf = useRef(0);
  const [shown, setShown] = useState(() => new Map());

  useEffect(() => {
    let changed = false;
    const now = performance.now();
    for (const o of objs) {
      if (o.v.k !== 's') continue;
      const n = o.v.p?.length ?? 0;
      const prev = known.current.get(o.id);
      if (prev && prev.n === n) continue;
      known.current.set(o.id, { n, at: now });
      if (prev == null || n < prev.n) continue;           // first sight (loaded page) or shorter: shown at once
      const cur = moving.current.get(o.id);
      const from = cur ? Math.round(cur.from + (cur.to - cur.from) * Math.min(1, (now - cur.at) / cur.ms)) : prev.n;
      moving.current.set(o.id, { from, to: n, at: now, ms: Math.max(150, Math.min(1200, now - prev.at)) });
      changed = true;
    }
    if (!changed || raf.current) return;
    const step = (t) => {
      const next = new Map();
      for (const [id, m] of moving.current) {
        const k = Math.min(1, (t - m.at) / m.ms);
        if (k >= 1) moving.current.delete(id); else next.set(id, Math.round(m.from + (m.to - m.from) * k));
      }
      setShown(next);
      raf.current = moving.current.size ? requestAnimationFrame(step) : 0;
    };
    raf.current = requestAnimationFrame(step);
  }, [objs]);
  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);
  return shown;
}
