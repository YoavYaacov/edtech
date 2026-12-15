import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { fetchUnreadCount } from './chatApi';

// The number on the chat icon. Called ONCE from AppShell (it mounts the icon twice: sidebar + mobile top bar).
// Chat is approved as live (UX_DECISIONS §1.16), and there is no Realtime here, so the count is asked for again every
// 30 seconds while the tab is visible, on focus and after every navigation. A failed ask keeps the last number.
const EVERY_MS = 30_000;

export function useChatUnread() {
  const [count, setCount] = useState(0);
  const location = useLocation();
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const { data, error } = await fetchUnreadCount();
      if (!error && typeof data === 'number') setCount(data);
    } catch { /* keep the last number */ } finally { busy.current = false; }
  }, []);

  useEffect(() => { refresh(); }, [location.key, refresh]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') refresh(); };
    const timer = setInterval(tick, EVERY_MS);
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
  }, [refresh]);

  return count;
}

export const announceChatRead = () => window.dispatchEvent(new Event('hevanti:chat-read'));
