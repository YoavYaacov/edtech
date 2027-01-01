import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { LASER_ID, laserAt, laserSchedule } from './boardModel';
import styles from './board.module.css';

// The laser pointer: a small red dot with a short fading tail, drawn over the board in screen pixels (its size does
// not change with the zoom). It is fed points in board units with the time each should be shown ({ x, y, at } on
// performance.now()'s clock) and draws itself with requestAnimationFrame, so the board does not re-render.
const TAIL_MS = 260;
const GONE_MS = 160; // the dot fades out this fast when the laser is turned off
const frame = (f) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 16));
const unframe = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id));

export const LaserLayer = forwardRef(function LaserLayer({ cam }, ref) {
  const camRef = useRef(cam);
  camRef.current = cam;
  const pts = useRef([]);
  const hideAt = useRef(null);
  const raf = useRef(0);
  const svg = useRef(null);
  const tail = useRef(null);
  const dot = useRef(null);
  const halo = useRef(null);

  const draw = useCallback(() => {
    raf.current = 0;
    const now = performance.now();
    const c = camRef.current;
    const list = pts.current;
    // keep only what the tail can still show
    while (list.length > 2 && list[1].at < now - TAIL_MS - 50) list.shift();
    const head = laserAt(list, now);
    const off = hideAt.current != null && now >= hideAt.current;
    const fade = off ? Math.max(0, 1 - (now - hideAt.current) / GONE_MS) : 1;
    const el = svg.current;
    if (!el) return;
    if (!head || fade <= 0) {
      el.style.opacity = '0';
      if (off) { pts.current = []; hideAt.current = null; }
      if (list.length && list[list.length - 1].at > now && !off) raf.current = frame(draw);
      return;
    }
    const sx = (head.x - c.x) * c.z; const sy = (head.y - c.y) * c.z;
    const trail = [];
    for (let t = now - TAIL_MS; t < now; t += 20) { const q = laserAt(list, t); if (q) trail.push(`${((q.x - c.x) * c.z).toFixed(1)},${((q.y - c.y) * c.z).toFixed(1)}`); }
    trail.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
    el.style.opacity = String(fade);
    tail.current.setAttribute('points', trail.join(' '));
    dot.current.setAttribute('cx', sx); dot.current.setAttribute('cy', sy);
    halo.current.setAttribute('cx', sx); halo.current.setAttribute('cy', sy);
    const moving = list[list.length - 1].at > now - TAIL_MS;
    if (moving || off || hideAt.current != null) raf.current = frame(draw);
  }, []);
  const wake = useCallback(() => { if (!raf.current) raf.current = frame(draw); }, [draw]);

  useImperativeHandle(ref, () => ({
    add(more) { if (!more?.length) return; hideAt.current = null; pts.current.push(...more); wake(); },
    hide(at = performance.now()) { if (!pts.current.length) return; hideAt.current = at; wake(); },
  }), [wake]);
  useEffect(() => { wake(); }, [cam, wake]); // the board moved: the dot moves with it
  useEffect(() => () => unframe(raf.current), []);

  return (
    <svg ref={svg} className={styles.laser} style={{ opacity: 0 }} aria-hidden="true">
      <polyline ref={tail} className={styles.laserTail} points="" />
      <circle ref={halo} className={styles.laserHalo} r={11} cx={-50} cy={-50} />
      <circle ref={dot} className={styles.laserDot} r={5} cx={-50} cy={-50} />
    </svg>
  );
});

// A student's laser: follows the teacher's '_laser' object. The value the page held when it opened is skipped (it may
// be old); every change after that is played a little later, at the teacher's pace.
export function StudentLaser({ objs, cam }) {
  const layer = useRef(null);
  const v = objs.get(LASER_ID)?.v ?? null;
  const first = useRef(true);
  const last = useRef({ abs: -Infinity, at: -Infinity });
  useEffect(() => {
    if (first.current) { first.current = false; if (v?.on && v.e) last.current.abs = Number(v.e); return; }
    const now = performance.now();
    const r = laserSchedule(v, now, last.current.abs, last.current.at);
    if (r.hide) { layer.current?.hide(Math.max(now, last.current.at)); return; }
    last.current = { abs: r.lastAbs, at: r.lastAt };
    layer.current?.add(r.pts);
  }, [v]);
  return <LaserLayer ref={layer} cam={cam} />;
}
