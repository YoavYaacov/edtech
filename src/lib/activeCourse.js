// The student's ACTIVE COURSE is kept per tab (sessionStorage) so it survives navigation and refresh, and is cleared on
// sign-out so that every new login with several courses starts at the course picker (no auto-pick of first/last).
const PREFIX = 'hevanti.activeCourse:';
export const readActiveCourse = (userId) => { try { return sessionStorage.getItem(PREFIX + userId); } catch { return null; } };
export const writeActiveCourse = (userId, courseId) => { try { sessionStorage.setItem(PREFIX + userId, courseId); } catch { /* private mode: stays in memory only */ } };
export function clearActiveCourse() {
  try { Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* ignore */ }
}
