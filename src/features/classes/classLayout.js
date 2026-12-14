// Order of the class page cards (C4, decision D26 / 1.27 #2). The teacher sets it per class; the students of the
// class see the same order. Stored as an array of card keys; keys it leaves out follow in the default order, so a
// card added later needs no data change.
export const CARD_KEYS = ['assignments', 'board', 'progress', 'links', 'files', 'students'];

// keys: the cards this page shows (the student page has no students card)
export function orderCards(layout, keys = CARD_KEYS) {
  const saved = Array.isArray(layout) ? layout.filter((k, i) => keys.includes(k) && layout.indexOf(k) === i) : [];
  return [...saved, ...keys.filter((k) => !saved.includes(k))];
}

// move one key by delta places, inside the list
export function moveKey(order, key, delta) {
  const from = order.indexOf(key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= order.length) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}

// put key where target is (drag and drop)
export function dropKey(order, key, target) {
  if (key === target) return order;
  return moveKey(order, key, order.indexOf(target) - order.indexOf(key));
}

export const isDefaultOrder = (order) => order.every((k, i) => k === CARD_KEYS[i]);
