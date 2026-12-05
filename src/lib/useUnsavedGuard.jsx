import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { common } from '../i18n/he';

// Protects unsaved work. The app uses <BrowserRouter> (no data router, so no useBlocker), therefore:
//  * closing/reloading the tab  -> the browser's own "leave site?" prompt (beforeunload);
//  * clicking an in-app link     -> intercepted in the capture phase, a dialog asks "stay / leave", leaving navigates on confirm.
// The browser Back button is not intercepted (a limitation of BrowserRouter).
// Usage: const guard = useUnsavedGuard(dirty);  ...  {guard}   (render the returned element once on the page)
export function useUnsavedGuard(dirty) {
  const navigate = useNavigate();
  const location = useLocation();
  const [target, setTarget] = useState(null);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target?.closest?.('a[href]');
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      let url;
      try { url = new URL(a.href, window.location.href); } catch { return; }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page (e.g. hash only)
      e.preventDefault();
      e.stopPropagation();
      setTarget(`${url.pathname}${url.search}${url.hash}`);
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, location.pathname, location.search]);

  return (
    <ConfirmDialog
      open={target !== null}
      title={common.unsavedTitle}
      body={common.unsavedBody}
      confirmLabel={common.unsavedLeave}
      cancelLabel={common.unsavedStay}
      danger
      onCancel={() => setTarget(null)}
      onConfirm={() => { const to = target; setTarget(null); navigate(to); }}
    />
  );
}
