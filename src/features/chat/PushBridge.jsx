import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { syncPush } from '../../lib/push';
import { backToList, convLinkProps, isConvPath } from './chatNav';

// M23: once a user is signed in, a phone that already allows notifications is subscribed and saved (on by default). And a tap on a notification that reaches an open app (the service worker could not move it itself)
// opens the conversation here, without reloading. Inside the chat it keeps the chat's Back order (chatNav.js): a
// conversation above the list, never one conversation above another.
export default function PushBridge() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const here = useRef(location); here.current = location;
  const userId = profile?.id ?? null;
  useEffect(() => { if (userId) syncPush(); }, [userId]);
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return undefined;
    const onMessage = (e) => {
      const url = e.data?.type === 'open' ? e.data.url : null;
      if (typeof url !== 'string' || !/^\/(teacher|student)\/chat(\/[0-9a-f-]{36})?$/.test(url)) return;
      const loc = here.current; const base = url.split('/').slice(0, 3).join('/');
      if (!loc.pathname.startsWith(base)) { navigate(url, { state: { chatFrom: loc.pathname } }); return; }
      if (loc.pathname === url) return;
      if (isConvPath(url)) navigate(url, convLinkProps(loc)); else backToList(navigate, loc, base);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);
  return null;
}
