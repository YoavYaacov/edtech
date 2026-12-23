import { useLayoutEffect, useRef, useState } from 'react';
import { reducedMotion } from '../../lib/pageTransitions';

// The body of something that opens and closes (a topic-tree unit, ✅ Yoav 23.12): opening, the area grows to its
// height and its items come up one after another, each growing in like the YouTube player does; closing, the same in
// reverse, so the content stays in place until the area has folded (it is not removed first). Reduced motion: it just
// shows / hides. While closing the content is inert, so nothing in it can be reached.
//   open       whether it is open
//   items      selector of the items that grow in one after another (first 14; the rest come together)
// opening and closing at the same pace (✅ Yoav 23.12: the closing pace is right, opening must not feel faster)
const OPEN_MS = 280;
const CLOSE_MS = 280;
const EASE_IN_OUT = 'cubic-bezier(0.4, 0, 0.2, 1)';
const STAGGER = 24;

export default function Reveal({ open, id, className, items = 'li', children }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true); // opening: render the content right away (this render)
  const first = useRef(true);
  const running = useRef([]);

  useLayoutEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    const el = ref.current;
    const now = el ? el.getBoundingClientRect().height : 0; // measured before stopping a running fold, so a reversal starts where it is
    running.current.forEach((a) => a.cancel()); running.current = [];
    if (!el || typeof el.animate !== 'function' || reducedMotion()) { if (!open) setShown(false); return undefined; }
    if (open) {
      const full = el.scrollHeight;
      el.style.overflow = 'clip';
      const h = el.animate([{ height: `${Math.min(now, full) || 0}px` }, { height: `${full}px` }], { duration: OPEN_MS, easing: EASE_IN_OUT });
      h.onfinish = () => { el.style.overflow = ''; };
      h.oncancel = h.onfinish;
      running.current.push(h);
      [...el.querySelectorAll(items)].slice(0, 14).forEach((it, i) => {
        running.current.push(it.animate([{ opacity: 0, transform: 'translateY(-8px) scale(0.94)' }, { opacity: 1, transform: 'none' }],
          { duration: OPEN_MS - 40, delay: 40 + i * STAGGER, easing: EASE_IN_OUT, fill: 'backwards' }));
      });
      return undefined;
    }
    // closing: fold to 0, then remove the content
    el.style.overflow = 'clip';
    const h = el.animate([{ height: `${now}px` }, { height: '0px' }], { duration: CLOSE_MS, easing: EASE_IN_OUT, fill: 'forwards' });
    running.current.push(h);
    [...el.querySelectorAll(items)].slice(0, 14).forEach((it) => {
      running.current.push(it.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px) scale(0.96)' }],
        { duration: CLOSE_MS * 0.7, easing: EASE_IN_OUT, fill: 'forwards' }));
    });
    h.onfinish = () => { el.style.overflow = ''; running.current = []; setShown(false); };
    return undefined;
  }, [open, items]);

  if (!shown) return null;
  return (
    <div ref={ref} id={id} className={className} inert={!open || undefined} aria-hidden={!open || undefined}>
      {children}
    </div>
  );
}
