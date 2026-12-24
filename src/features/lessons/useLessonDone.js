import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { screenKey, stepsToPrevScreen } from '../../lib/navHistory';

// The ✓ on a lesson's last step: back to the screen the user came from (usually the lessons list), through the browser
// history, so that screen comes back scrolled where it was (useNavHistory) with its open topics. When the origin is
// unknown (opened from a link or after a reload), the lessons list itself.
export function useLessonDone(listPath) {
  const loc = useLocation(); const navigate = useNavigate();
  return useCallback(() => {
    const steps = stepsToPrevScreen(screenKey(loc), listPath);
    if (steps > 0) navigate(-steps); else navigate(listPath);
  }, [loc, navigate, listPath]);
}
