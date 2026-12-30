import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { syncPush } from '../../lib/push';

// M23: once a user is signed in, a device that already has phone notifications on is saved again (its address can
// change). And a tap on a notification that reaches an open app (the service worker could not move it itself)
// opens the conversation here, without reloading.
export default function PushBridge() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const userId = profile?.id ?? null;
  useEffect(() => { if (userId) syncPush(); }, [userId]);
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return undefined;
    const onMessage = (e) => {
      const url = e.data?.type === 'open' ? e.data.url : null;
      if (typeof url === 'string' && /^\/(teacher|student)\/chat(\/[0-9a-f-]{36})?$/.test(url)) navigate(url);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);
  return null;
}
