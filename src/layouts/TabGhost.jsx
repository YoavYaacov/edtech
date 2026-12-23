import { forwardRef, useState } from 'react';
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
