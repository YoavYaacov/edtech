import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { fetchMyChats, fetchUnreadCount } from './chatApi';
import { unreadIn } from './chatModel';
import { useLiveRefresh, useLiveStatus } from '../../lib/live';

// The number on the chat icon. Called ONCE from AppShell (it mounts the icon twice: sidebar + mobile top bar).
// Chat is approved as live (UX_DECISIONS §1.16), and there is no Realtime here, so the count is asked for again every
// 30 seconds while the tab is visible, on focus and after every navigation. A failed ask keeps the last number.
const EVERY_MS = 30_000;
const EVERY_LIVE_MS = 120_000; // with live updates (M20) a chat ping refreshes it at once

// classIds: a student's current course (see useCourseClasses): the number counts only that course's class chats and
// the personal chat. undefined = still loading (nothing asked yet), null = everything (a teacher).
export function useChatUnread(classIds = null) {
  const [count, setCount] = useState(0);
  const location = useLocation();
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current || classIds === undefined) return;
    busy.current = true;
    try {
      if (classIds) {
        const { data, error } = await fetchMyChats();
        if (!error && Array.isArray(data)) setCount(unreadIn(data, classIds));
      } else {
        const { data, error } = await fetchUnreadCount();
        if (!error && typeof data === 'number') setCount(data);
      }
    } catch { /* keep the last number */ } finally { busy.current = false; }
  }, [classIds]);

  const live = useLiveStatus() === 'live';
  useLiveRefresh(['chat'], refresh, { delay: 400 });
  useEffect(() => { refresh(); }, [location.key, refresh]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') refresh(); };
    const timer = setInterval(tick, live ? EVERY_LIVE_MS : EVERY_MS);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', tick);
    // the chat screen tells us when it marked a conversation as read, so the number drops at once
    window.addEventListener('hevanti:chat-read', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('hevanti:chat-read', refresh);
    };
  }, [refresh, live]);

  return count;
}

export const announceChatRead = () => window.dispatchEvent(new Event('hevanti:chat-read'));
