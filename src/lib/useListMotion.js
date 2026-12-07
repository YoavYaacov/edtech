import { useEffect, useRef, useState } from 'react';

// Add/remove animation for a live list, without a library (UX_DECISIONS §1.14).
// - items that appear AFTER the first render get `motion-item-in` (the initial paint of a list never animates);
// - leave(id, action) plays `motion-item-out`, then runs the action; if the action fails the row simply comes back.
// Usage: const m = useListMotion(ids);  <li className={m.cls(id)}>  …  onClick={() => m.leave(id, () => remove(id))}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function useListMotion(ids, exitMs = 150) {
  const first = useRef(true);
  const seen = useRef(new Set());
  const [entering, setEntering] = useState(() => new Set());
  const [leaving, setLeaving] = useState(() => new Set());
  const key = ids.join('|');

  useEffect(() => {
    if (first.current) { first.current = false; seen.current = new Set(ids); return; }
    const fresh = ids.filter((i) => !seen.current.has(i));
    ids.forEach((i) => seen.current.add(i));
    if (fresh.length) setEntering((s) => new Set([...s, ...fresh]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  async function leave(id, action) {
    setLeaving((s) => new Set(s).add(id));
    await wait(exitMs);
    try { return await action(); } finally {
      setLeaving((s) => { const n = new Set(s); n.delete(id); return n; });
    }
  }
  const cls = (id) => (leaving.has(id) ? 'motion-item-out' : entering.has(id) ? 'motion-item-in' : '');
  return { cls, leave };
}
