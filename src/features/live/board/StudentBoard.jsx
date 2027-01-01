import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Scan, ZoomIn, ZoomOut } from 'lucide-react';
import IconButton from '../../../components/ui/IconButton';
import { LoadingState } from '../../../components/ui/States';
import { signBoardImages } from '../liveApi';
import BoardView, { useReveal } from './BoardView';
import { StudentLaser } from './Laser';
import { BG_ID, VIEW_ID, bboxOf, clampZoom, drawable, fitRect, imagePathOk, toWorld, unionBox, zoomAt } from './boardModel';
import { liveBoard as t } from '../../../i18n/he';
import styles from './board.module.css';

// A student's view of a board page (M29): watch only. By default the camera follows the area the teacher looks at,
// fitted to this screen (a phone sees the same area, smaller). Dragging, pinching or the wheel lets the student look
// around on their own; "back to the teacher" follows again. New strokes are drawn gradually, like handwriting.
export default function StudentBoard({ item, board, loadBoard, classId, ended }) {
  useEffect(() => {
    if (!board || board.rev < (item.rev ?? 0)) loadBoard(item.id);
  }, [board, item.id, item.rev, loadBoard]);
  if (!board) return <div className={styles.stage}><LoadingState /></div>;
  return <Watch key={item.id} objs={board.objs} classId={classId} ended={ended} />;
}

function Watch({ objs, classId, ended }) {
  const list = useMemo(() => drawable(objs), [objs]);
  const reveal = useReveal(list);
  const vp = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [following, setFollowing] = useState(!ended);
  const [own, setOwnState] = useState(null);
  const ownRef = useRef(null);
  const setOwn = useCallback((c) => { ownRef.current = c; setOwnState(c); }, []);
  const [urls, setUrls] = useState(() => new Map());

  useEffect(() => {
    const el = vp.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const view = objs.get(VIEW_ID)?.v?.b;
  const teacherCam = useMemo(() => {
    if (!size.w) return null;
    if (view) return fitRect({ x: view[0], y: view[1], w: view[2], h: view[3] }, size, 4);
    const box = unionBox(list.map((o) => bboxOf(o.v)));
    return box ? fitRect(box, size, 24) : { x: -size.w / 2, y: -size.h / 2, z: 1 };
  }, [view?.[0], view?.[1], view?.[2], view?.[3], size, list.length === 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const cam = (following ? teacherCam : own) ?? teacherCam ?? { x: 0, y: 0, z: 1 };
  const camRef = useRef(cam);
  camRef.current = cam;

  const takeOver = useCallback(() => {
    if (ownRef.current == null || following) setOwn(camRef.current);
    setFollowing(false);
  }, [following, setOwn]);

  // images: signed links, only for paths of this class
  useEffect(() => {
    const need = [...new Set(list.filter((o) => o.v.k === 'i' && imagePathOk(o.v.src, classId) && !urls.has(o.v.src)).map((o) => o.v.src))];
    if (need.length) signBoardImages(need).then(({ data }) => { if (data) setUrls((m) => new Map([...m, ...Object.entries(data).filter(([, u]) => u)])); });
  }, [list, classId, urls]);
  const imageUrl = useCallback((p) => (imagePathOk(p, classId) ? urls.get(p) ?? null : null), [urls, classId]);

  // looking around: one finger / mouse drags, two fingers pinch, wheel pans (Ctrl + wheel zooms)
  const pointers = useRef(new Map());
  const g = useRef(null);
  const local = (e) => { const r = vp.current.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; };
  const onPointerDown = (e) => {
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    try { vp.current.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const base = following || !ownRef.current ? camRef.current : ownRef.current;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const c = { sx: (a.sx + b.sx) / 2, sy: (a.sy + b.sy) / 2 };
      g.current = { mode: 'pinch', d: Math.hypot(a.sx - b.sx, a.sy - b.sy) || 1, cam: base, w: toWorld(base, c.sx, c.sy) };
    } else if (pointers.current.size === 1) g.current = { mode: 'pan', start: p, cam: base, moved: false };
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId) || !g.current) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const s = g.current;
    if (s.mode === 'pan') {
      if (!s.moved && Math.hypot(p.sx - s.start.sx, p.sy - s.start.sy) < 4) return;
      s.moved = true;
      setFollowing(false);
      setOwn({ ...s.cam, x: s.cam.x - (p.sx - s.start.sx) / s.cam.z, y: s.cam.y - (p.sy - s.start.sy) / s.cam.z });
    } else if (s.mode === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      const z = clampZoom(s.cam.z * (Math.hypot(a.sx - b.sx, a.sy - b.sy) / s.d));
      const c = { sx: (a.sx + b.sx) / 2, sy: (a.sy + b.sy) / 2 };
      setFollowing(false);
      setOwn({ x: s.w.x - c.sx / z, y: s.w.y - c.sy / z, z });
    }
  };
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 1 && g.current?.mode === 'pinch') {
      const [p] = [...pointers.current.values()];
      g.current = { mode: 'pan', start: p, cam: ownRef.current ?? camRef.current, moved: true };
    } else if (!pointers.current.size) g.current = null;
  };
  useEffect(() => {
    const el = vp.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const c = camRef.current;
      setFollowing(false);
      if (e.ctrlKey || e.metaKey) setOwn(zoomAt(c, e.clientX - r.left, e.clientY - r.top, c.z * Math.exp(-e.deltaY * 0.0022)));
      else setOwn({ ...c, x: c.x + e.deltaX / c.z, y: c.y + e.deltaY / c.z });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setOwn]);

  const zoomBy = (k) => { takeOver(); setOwn(zoomAt(camRef.current, size.w / 2, size.h / 2, camRef.current.z * k)); };
  const fitAll = () => {
    const box = unionBox(list.map((o) => bboxOf(o.v)));
    if (!box) return;
    setFollowing(false);
    setOwn(fitRect(box, size, 24));
  };

  return (
    <div className={styles.stage}>
      <BoardView objs={list} cam={cam} bg={objs.get(BG_ID)?.v?.v ?? 'grid'} reveal={reveal} imageUrl={imageUrl} smooth={following}
        viewportRef={vp} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        aria-label={t.name} role="img">
        {!list.length && <p className={styles.empty}>{t.emptyStudent}</p>}
        {!ended && <StudentLaser objs={objs} cam={cam} />}
        <div className={`${styles.corner} ${styles.cornerEnd}`} onPointerDown={(e) => e.stopPropagation()}>
          <IconButton icon={ZoomOut} label={t.zoomOut} onClick={() => zoomBy(1 / 1.25)} />
          <IconButton icon={ZoomIn} label={t.zoomIn} onClick={() => zoomBy(1.25)} />
          <IconButton icon={Scan} label={t.fitAll} disabled={!list.length} onClick={fitAll} />
        </div>
        {!following && !ended && (
          <button type="button" className={styles.follow} onPointerDown={(e) => e.stopPropagation()} onClick={() => setFollowing(true)}>
            <Crosshair size={16} aria-hidden="true" />{t.backToTeacher}
          </button>
        )}
      </BoardView>
    </div>
  );
}
