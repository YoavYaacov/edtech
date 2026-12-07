import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { screenKey, stepsToPrevScreen } from '../../lib/navHistory';

// Back arrow. `to` is the LOGICAL parent, used when the origin is unknown (direct entry / opened from a link) and for
// "open in new tab". Otherwise a plain click goes back in the browser history to the screen the user actually came from,
// so scroll, search, filter and tab are restored by the browser/useNavHistory, and it never leaves the system.
// Click handler for any link that acts as "back" (also used by icon-only back buttons).
export function useBackClick(to, extra) {
  const loc = useLocation(); const navigate = useNavigate();
  return (e) => {
    extra?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const steps = stepsToPrevScreen(screenKey(loc), typeof to === 'string' ? to : to.pathname);
    if (steps > 0) { e.preventDefault(); navigate(-steps); }
  };
}

export default function BackLink({ to, children, className, icon: Icon = ChevronRight, ...rest }) {
  const onClick = useBackClick(to, rest.onClick);
  return <Link {...rest} to={to} className={className} onClick={onClick}><Icon size={16} aria-hidden="true" />{children}</Link>;
}
