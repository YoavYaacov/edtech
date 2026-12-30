// Pure helpers for the chat screens (no React, no network), so the rules are tested on their own.

// Polling: ask for what changed since the newest change we hold, minus a small overlap, so a message committed a moment
// "in the past" (clock skew, a slow transaction) is never skipped. Duplicates are merged away by id.
export const POLL_OVERLAP_MS = 10_000;

export function sinceFor(messages, serverNow) {
  let newest = null;
  for (const m of messages) if (m.updated_at && (!newest || m.updated_at > newest)) newest = m.updated_at;
  const base = newest ?? serverNow ?? null;
  if (!base) return null;
  return new Date(new Date(base).getTime() - POLL_OVERLAP_MS).toISOString();
}

// Merge a page or a poll into what is on screen: same id = the newer copy wins; the result stays in sending order.
export function mergeMessages(current, incoming) {
  if (!incoming?.length) return current;
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) {
    const old = byId.get(m.id);
    if (!old || !old.updated_at || (m.updated_at ?? '') >= old.updated_at) byId.set(m.id, m);
  }
  return [...byId.values()].sort((x, y) => (x.created_at === y.created_at ? (x.id < y.id ? -1 : 1) : x.created_at < y.created_at ? -1 : 1));
}

const dayKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

// Rows for the message list: a day separator before the first message of each day; consecutive messages of the same
// author within 5 minutes are grouped (the name is shown once, on the first).
export function messageRows(messages) {
  const rows = [];
  let prev = null;
  for (const m of messages) {
    const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
    if (newDay) rows.push({ type: 'day', key: `d-${m.id}`, at: m.created_at });
    const sameAuthor = prev && !newDay && prev.author_name === m.author_name && prev.mine === m.mine
      && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60_000;
    rows.push({ type: 'msg', key: m.id, message: m, first: !sameAuthor });
    prev = m;
  }
  return rows;
}

// The conversations list. With no search: conversations that have messages, then class chats with none yet (a
// teacher with 50 students should not see 50 empty rows). With a search: every conversation whose name matches.
export function visibleChats(chats, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (q) return chats.filter((c) => `${c.title ?? ''} ${c.course_title ?? ''}`.toLowerCase().includes(q));
  return chats.filter((c) => c.last_at || c.kind === 'class');
}

// A student sees, in each course, only that course's class chats; the personal chat with the teacher is in every
// course. classIds: a Set of the course's class ids, or null for no filter (a teacher, or the classes could not load).
export const inCourse = (chats, classIds) => (classIds ? chats.filter((c) => c.kind !== 'class' || classIds.has(c.class_id)) : chats);
export const unreadIn = (chats, classIds) => inCourse(chats, classIds).reduce((n, c) => n + (Number(c.unread) || 0), 0);

export const chatKey = (c) => c.thread_id ?? `${c.kind}:${c.class_id ?? c.person_id}`;

// A message is at most 2000 characters (the database refuses longer); blank text is not sent.
export const MAX_BODY = 2000;
export const canSend = (text) => { const t = String(text ?? '').trim(); return t.length > 0 && t.length <= MAX_BODY; };

// Bubble colours come from the conversation's own colour family, like a messaging app's theme: each bubble takes a
// neighbouring hue of the conversation's hue (never the same, at most 24° away), so the screen reads as one palette.
// Mine lean one way, the teacher's the other way, and in a class chat each student keeps a steady near hue of their own.
const STUDENT_SHIFTS = [-24, -12, 12, 24];
const wrap = (h) => ((Math.round(h) % 360) + 360) % 360;
export function bubbleHue(convHue, m) {
  if (m.mine) return wrap(convHue - 16);
  if (m.from_teacher) return wrap(convHue + 16);
  const s = String(m.author_id ?? m.author_name ?? '');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return wrap(convHue + STUDENT_SHIFTS[h % STUDENT_SHIFTS.length]);
}
