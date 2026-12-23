import { startTransition, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Router, UNSAFE_createBrowserHistory as createBrowserHistory } from 'react-router-dom';
import { planTransition, runPageTransition } from './pageTransitions';
import { preloadRoute } from '../routes/lazyPages';

// <BrowserRouter> with animated screen changes. Same history and behaviour as BrowserRouter; the only difference is HOW
// the new location is rendered: when the move has an animation (pageTransitions.js), the new screen is rendered
// synchronously inside a view transition (so the old and new screens can be animated together); otherwise it is rendered
// as BrowserRouter does (a React transition). Links, navigate(), the browser's back/forward and Android back all go
// through here, so every page change gets its animation without touching the pages.
export default function AnimatedRouter({ children }) {
  const historyRef = useRef(null);
  if (historyRef.current == null) historyRef.current = createBrowserHistory({ v5Compat: true });
  const history = historyRef.current;
  const [state, setStateImpl] = useState(() => ({ action: history.action, location: history.location }));
  const shown = useRef(state); // the location on screen (or about to be)
  const latest = useRef(state); // the newest location from history
  const seq = useRef(0);

  const setState = useCallback((next) => {
    const prev = shown.current; latest.current = next; shown.current = next;
    const id = ++seq.current;
    const plan = planTransition(prev.location, next.location, next.action);
    if (!plan) { startTransition(() => setStateImpl(next)); return; }
    // A moment for the new screen's code chunk (normally already loaded), so the animation shows the screen itself and
    // not an empty placeholder. Never longer than 300ms; a newer navigation in the meantime wins.
    let waited = false;
    const go = () => {
      if (waited || id !== seq.current) return;
      waited = true;
      runPageTransition(plan, () => flushSync(() => setStateImpl(latest.current)));
    };
    preloadRoute(next.location.pathname).then(go);
    setTimeout(go, 300);
  }, []);

  useLayoutEffect(() => history.listen(setState), [history, setState]);

  return <Router location={state.location} navigationType={state.action} navigator={history}>{children}</Router>;
}
