import { useEffect } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { NEVER, historyIdx, readNavLog } from '../../lib/navHistory';

// Back in the chat works like WhatsApp: a conversation → the list of conversations → the screen the chat was opened
// from. The browser history is kept in that one shape: [… the screen, the list, the conversation]. Moving from one
// conversation to another replaces the entry instead of adding one, so Back never walks through earlier conversations.
// Each chat entry carries in its history state:
//   chatOut  – how many steps back the screen outside the chat is (1 from the list, 2 from a conversation); 0 = unknown
//              (the entry below is a sign-in screen, or the log is missing), and then the X replaces instead of going back
//   fromList – a conversation whose entry right below is the list
//   chatFrom – the screen the chat was opened from (kept for the X when the history cannot be used)

export const isConvPath = (path) => /^\/(teacher|student)\/chat\/[^/?#]+/.test(path);

// How many steps back is the nearest screen outside the chat, by the per-tab log of history entries (navHistory)?
// 0 when it is unknown (direct entry, storage blocked, a sign-in screen below).
export function stepsOutOfChat(base) {
  const log = readNavLog(); const idx = historyIdx(); const area = base.split('/')[1];
  for (let j = idx - 1; j >= 0; j -= 1) {
    const e = log[j];
    if (!e) return 0;
    if (e.key.startsWith(base)) continue; // older chat entries (from before this shape) are skipped
    if (NEVER.has(e.key.split('?')[0])) return 0;
    return e.key.split('/')[1] === area ? idx - j : 0;
  }
  return 0;
}

// How to open a conversation from where the user is now: from the list it is pushed above the list; from another open
// conversation (side by side on a computer, or a notification) it takes that conversation's place.
export function convLinkProps(location) {
  const s = location.state ?? {};
  if (isConvPath(location.pathname) && s.fromList) return { replace: true, state: s };
  return { replace: false, state: { fromList: true, chatOut: s.chatOut ? s.chatOut + 1 : 0, chatFrom: s.chatFrom } };
}

// Back from a conversation to the list: the entry below it when that is the list, otherwise the list takes its place.
export function backToList(navigate, location, base) {
  const s = location.state ?? {};
  if (s.fromList && historyIdx() >= 1) { navigate(-1); return; }
  navigate(base, { replace: true, state: { chatOut: s.chatOut > 1 ? s.chatOut - 1 : 0, chatFrom: s.chatFrom } });
}

// Out of the chat (the X on a phone, Back from the list): back through the history to the screen it was opened from,
// so the chat does not stay above it in the history. When that is unknown, the chat is replaced by that screen.
export function leaveChat(navigate, location, fallback) {
  const out = location.state?.chatOut;
  if (out && historyIdx() >= out) { navigate(-out); return; }
  navigate(fallback, { replace: true });
}

// Puts a chat entry reached in any other way (a link from the class page, a notification, an address typed in, a
// reload in a new tab) into the shape above, once, without visible movement: the list goes under a conversation, and
// when the chat is the first screen of the tab (a notification opened the app) the home screen goes under the list.
export function normalizeChat(navigate, location, { base, home, threadId }) {
  const s = location.state ?? {};
  const fresh = historyIdx() === 0;
  const out = fresh ? 1 : stepsOutOfChat(base);
  const list = { chatOut: out, chatFrom: s.chatFrom };
  if (fresh) { navigate(home, { replace: true }); navigate(base, { state: list }); } else navigate(base, { replace: true, state: list });
  if (threadId) navigate(`${base}/${threadId}`, { state: { fromList: true, chatOut: out ? out + 1 : 0, chatFrom: s.chatFrom } });
}

// Is this chat entry already in the shape? (A conversation above the list, or the list with its way out.)
export const inShape = (location, threadId) => (threadId ? Boolean(location.state?.fromList) : Number.isInteger(location.state?.chatOut));

// Keeps the chat's entries in that shape. Not when the user went Back or Forward to an entry: that entry is where the
// user asked to be. `skip` while the page is still finding a conversation (?class= / ?person=), which does it itself.
export function useChatHistoryShape({ base, home, threadId, skip = false }) {
  const location = useLocation(); const navigate = useNavigate(); const navType = useNavigationType();
  useEffect(() => {
    if (skip || inShape(location, threadId)) return;
    if (navType === 'POP' && historyIdx() > 0) return;
    normalizeChat(navigate, location, { base, home, threadId });
  }, [location.key, skip]); // eslint-disable-line react-hooks/exhaustive-deps
}
