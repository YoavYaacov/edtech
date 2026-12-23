import { Suspense, forwardRef, useContext, useMemo, useState } from 'react';
import { UNSAFE_LocationContext, UNSAFE_NavigationContext, UNSAFE_RouteContext } from 'react-router-dom';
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
// A prepared screen never moves the app: a page that redirects when it opens (<Navigate>, navigate()) would otherwise
// take the user away from the screen they are on (the student's subjects screen jumped there from the home screen).
// Its navigator ignores every move. `item.home` / `item.params`: the screen the destination really opens on (e.g. the
// student's subjects tab opens on the active course's map), so the pane shows that screen and not the redirect.
export const TabPane = forwardRef(function TabPane({ item, side }, ref) {
  const Page = item.page;
  const path = item.home ?? item.to;
  const location = { pathname: path, search: '', hash: '', state: null, key: `pane-${path}` };
  const nav = useContext(UNSAFE_NavigationContext);
  const navCtx = useMemo(() => ({ ...nav, navigator: { ...nav.navigator, push() {}, replace() {}, go() {} } }), [nav]);
  const routeCtx = useMemo(() => ({ outlet: null, isDataRoute: false,
    matches: [{ params: item.params ?? {}, pathname: path, pathnameBase: path, route: { path } }] }), [item.params, path]);
  return (
    <div ref={ref} className={`hued ${styles.ghost} ${styles.pane}`} style={{ ...hueStyle(item.hue), transform: `translate3d(${side * 100}vw, 0, 0)` }}
      aria-hidden="true" inert data-pane={item.to}>
      <div className={styles.content}>
        <AreaContext.Provider value={{ icon: item.icon, hue: item.hue }}>
          <UNSAFE_NavigationContext.Provider value={navCtx}>
            <UNSAFE_LocationContext.Provider value={{ location, navigationType: 'POP' }}>
              <UNSAFE_RouteContext.Provider value={routeCtx}>
                <ErrorBoundary resetKey={path}>
                  <Suspense fallback={<div data-pane-pending="" />}><Page /></Suspense>
                </ErrorBoundary>
              </UNSAFE_RouteContext.Provider>
            </UNSAFE_LocationContext.Provider>
          </UNSAFE_NavigationContext.Provider>
        </AreaContext.Provider>
      </div>
    </div>
  );
});
