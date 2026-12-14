import { createContext, useContext } from 'react';

// The area (menu destination) the current screen belongs to: its icon and colour. The page header shows them as a
// small tile next to the title, and the screen's accents (section headings, selected pills) take the same hue.
// Outside the app shell (sign-in, tests) there is no area and nothing extra is drawn.
export const AreaContext = createContext(null);
export const useArea = () => useContext(AreaContext);
