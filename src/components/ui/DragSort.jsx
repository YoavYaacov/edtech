import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import { useTooltip } from './Tooltip';
import { common } from '../../i18n/he';
import styles from './DragSort.module.css';

// Reordering by dragging the three-bar handle (✅ Yoav 14.12: no up/down arrows anywhere, drag only).
// Pointer events, so it works the same with a mouse, a finger and a pen. The handle is a real button, so the
// keyboard keeps a way too: focus it and press ↑ / ↓ (no arrows are drawn). Several lists can share one hook,
// each under its own `group` (the topic tree has a list per parent).
//
//   const sort = useDragSort((group, from, to) => ..., { disabled });
//   <li {...sort.item(group, i)}> <DragHandle sort={sort} group={group} index={i} count={n} label={title} /> ...
export function arrayMove(list, from, to) {
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

function scrollParent(el) {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

export function useDragSort(onMove, { disabled = false } = {}) {
  const els = useRef(new Map()); // group -> element per index
  const live = useRef(null); // the drag in progress (kept out of state so pointer moves stay cheap)
  const [drag, setDrag] = useState(null); // { group, from, over, dy, shift } while something is being dragged
  const moveRef = useRef(onMove);
  moveRef.current = onMove;

  const stop = useCallback(() => {
    const s = live.current;
    live.current = null;
    if (s) { cancelAnimationFrame(s.raf); document.documentElement.removeAttribute('data-sorting'); }
    setDrag(null);
    return s;
  }, []);
  useEffect(() => stop, [stop]);

  const update = useCallback(() => {
    const s = live.current;
    if (!s) return;
    const dy = s.y - s.y0 + ((s.scroller.scrollTop ?? 0) - s.top0);
    const center = s.rects[s.from].top + s.rects[s.from].height / 2 + dy;
    const mid = (j) => s.rects[j].top + s.rects[j].height / 2;
    let over = s.from;
    for (let j = s.from - 1; j >= 0 && center < mid(j); j -= 1) over = j;
    for (let j = s.from + 1; j < s.rects.length && center > mid(j); j += 1) over = j;
    s.over = over;
    setDrag({ group: s.group, from: s.from, over, dy, shift: s.shift });
  }, []);

  // keeps scrolling while the finger rests near the top or bottom edge of the scrolling area
  const autoScroll = useCallback(() => {
    const s = live.current;
    if (!s) return;
    const box = s.scroller === document.scrollingElement || s.scroller === document.documentElement
      ? { top: 0, bottom: window.innerHeight } : s.scroller.getBoundingClientRect();
    const edge = 48;
    const v = s.y < box.top + edge ? -(box.top + edge - s.y) / 4 : s.y > box.bottom - edge ? (s.y - (box.bottom - edge)) / 4 : 0;
    if (v) { s.scroller.scrollTop += Math.max(-14, Math.min(14, v)); update(); }
    s.raf = requestAnimationFrame(autoScroll);
  }, [update]);

  const start = (group, index, e) => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const list = els.current.get(group) ?? [];
    const rects = list.map((el) => el?.getBoundingClientRect());
    while (rects.length && !rects[rects.length - 1]) rects.pop();
    const r = rects[index];
    if (!r || rects.length < 2 || rects.some((x) => !x)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const next = rects[index + 1]; const prev = rects[index - 1];
    const gap = next ? next.top - r.bottom : prev ? r.top - prev.bottom : 0;
    const scroller = scrollParent(list[index]);
    live.current = { group, from: index, over: index, rects, shift: r.height + gap, y0: e.clientY, y: e.clientY,
      scroller, top0: scroller.scrollTop ?? 0, moved: false, raf: 0 };
  };
  const moveTo = (e) => {
    const s = live.current;
    if (!s) return;
    s.y = e.clientY;
    if (!s.moved) {
      if (Math.abs(s.y - s.y0) < 4) return;
      s.moved = true;
      document.documentElement.setAttribute('data-sorting', '');
      s.raf = requestAnimationFrame(autoScroll);
    }
    update();
  };
  const end = () => {
    const s = stop();
    if (s?.moved && s.over !== s.from) moveRef.current(s.group, s.from, s.over);
  };

  return {
    dragging: drag,
    item(group, index) {
      const ref = (el) => {
        if (!els.current.has(group)) els.current.set(group, []);
        els.current.get(group)[index] = el;
      };
      let transform;
      if (drag && drag.group === group) {
        const { from, over, dy, shift } = drag;
        if (index === from) transform = `translateY(${dy}px)`;
        else if (from < over && index > from && index <= over) transform = `translateY(${-shift}px)`;
        else if (over < from && index >= over && index < from) transform = `translateY(${shift}px)`;
      }
      const active = drag && drag.group === group;
      return {
        ref,
        style: transform ? { transform } : undefined,
        'data-sort': active ? (index === drag.from ? 'lifted' : 'shift') : undefined,
      };
    },
    handle(group, index, count) {
      return {
        onPointerDown: (e) => start(group, index, e),
        onPointerMove: moveTo,
        onPointerUp: end,
        onPointerCancel: () => stop(),
        onLostPointerCapture: () => { if (live.current) end(); },
        onKeyDown: (e) => {
          if (disabled) return;
          const to = e.key === 'ArrowUp' ? index - 1 : e.key === 'ArrowDown' ? index + 1 : null;
          if (to === null) return;
          e.preventDefault();
          if (to >= 0 && to < count) moveRef.current(group, index, to);
        },
      };
    },
  };
}

// The three-bar handle. `label` names the item; the tooltip says what the handle does.
export function DragHandle({ sort, group = '', index, count, label, disabled = false, className = '' }) {
  const tip = useTooltip(common.dragToReorder, { disabled });
  // touch long-press tooltips would pop up mid-drag, so the handle only shows its tooltip on hover and focus
  const { onTouchStart, onTouchEnd, onTouchCancel, onKeyDown: tipKey, ...tipProps } = tip.triggerProps;
  const h = sort.handle(group, index, count);
  return (
    <button type="button" className={`${styles.handle} ${className}`} disabled={disabled}
      aria-label={common.dragItem(label)} aria-roledescription={common.dragRole}
      {...tipProps} {...h} onKeyDown={(e) => { tipKey(e); h.onKeyDown(e); }}>
      <Menu size={18} aria-hidden="true" />
      {tip.node}
    </button>
  );
}

// Shows a dropped order right away while the save runs, so the list doesn't jump back until the reload arrives.
//   const pending = usePendingOrder();
//   const shown = pending.apply(group, list, (x) => x.id);
//   pending.hold(group, newIds, savePromise);
export function usePendingOrder() {
  const [pending, setPending] = useState(null); // { group, ids }
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  return {
    apply(group, list, idOf) {
      if (!pending || pending.group !== group || !list) return list;
      const byId = new Map(list.map((x) => [idOf(x), x]));
      const ordered = pending.ids.map((id) => byId.get(id)).filter(Boolean);
      return [...ordered, ...list.filter((x) => !pending.ids.includes(idOf(x)))];
    },
    hold(group, ids, promise) {
      const token = { group, ids };
      setPending(token);
      Promise.resolve(promise).finally(() => { if (alive.current) setPending((p) => (p === token ? null : p)); });
      return promise;
    },
  };
}
