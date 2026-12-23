import { Suspense, forwardRef, useState } from 'react';
import { UNSAFE_LocationContext } from 'react-router-dom';
import ErrorBoundary from '../components/ui/ErrorBoundary';
import PageHeader from '../components/ui/PageHeader';
import { AreaContext } from './AreaContext';
import { hueStyle } from './MenuNav';
import styles from './AppShell.module.css';

// The incoming bottom-bar destination while the screens slide (useTabPager): its icon in its colour and a calm outline
// of a header and content (no words, so nothing changes wording when the real screen arrives), so the screen that comes in is recognisable at once. The real screen replaces it the moment
// the slide ends. `bind` receives the setter (show(item) / show(null)); nothing else re-renders while the finger moves.
const TabGhost = forwardRef(function TabGhost({ bind }, ref) {
  const [item, setItem] = useState(null);
  bind.current = setItem;
  return (
    <div ref={ref} className={`hued ${styles.ghost}`} style={hueStyle(item?.hue)} hidden={!item} aria-hidden="true" inert>
      {item && (
        <div className={styles.content}>
          <AreaContext.Provider value={{ icon: item.icon, hue: item.hue }}>
            <PageHeader title={<span className={styles.ghostTitle} />} />
          </AreaContext.Provider>
          <div className={styles.ghostRows}><span /><span /><span /></div>
        </div>
      )}
    </div>
  );
});
export default TabGhost;

// A neighbouring bottom-bar destination's REAL screen, prepared in advance while the user is on a destination's main
// screen (phone only, ✅ Yoav 23.12: "the next page's own text, not empty boxes"). It renders the page itself (its own
// data, its own words) on a layer just off its side of the screen, so a swipe or a tap slides in the real thing. It is
// inert and hidden from screen readers, and lets taps through; it only ever shows the top of the page, which is where
// the page opens. After the slide it stays in place until the page under it has loaded, then goes.
export const TabPane = forwardRef(function TabPane({ item, side }, ref) {
  const Page = item.page;
  const location = { pathname: item.to, search: '', hash: '', state: null, key: `pane-${item.to}` };
  return (
    <div ref={ref} className={`hued ${styles.ghost} ${styles.pane}`} style={{ ...hueStyle(item.hue), transform: `translate3d(${side * 100}vw, 0, 0)` }}
      aria-hidden="true" inert data-pane={item.to}>
      <div className={styles.content}>
        <AreaContext.Provider value={{ icon: item.icon, hue: item.hue }}>
          <UNSAFE_LocationContext.Provider value={{ location, navigationType: 'POP' }}>
            <ErrorBoundary resetKey={item.to}>
              <Suspense fallback={<div data-pane-pending="" />}><Page /></Suspense>
            </ErrorBoundary>
          </UNSAFE_LocationContext.Provider>
        </AreaContext.Provider>
      </div>
    </div>
  );
});
