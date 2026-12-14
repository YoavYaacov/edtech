import { UNIT_HUES } from '../../lib/topicColors';
import styles from './HueAvatar.module.css';

// A stable hue for a list item (a class, a student): the same item always gets the same colour.
export function hueFor(seed) {
  const s = String(seed ?? '');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return UNIT_HUES[h % UNIT_HUES.length];
}

// A first name and a last name → up to two initials (Hebrew or Latin).
export function initials(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((p) => p[0]).join('');
}

// A small round (shape="circle", people) or rounded-square (shape="tile", things) pastel badge in the item's hue,
// with an icon or initials. Decorative: the item's name is always written next to it.
export default function HueAvatar({ seed, hue, name, icon: Icon, shape = 'circle', size = 34 }) {
  const h = hue ?? hueFor(seed ?? name);
  return (
    <span className={`hued ${styles.avatar}`} data-shape={shape} aria-hidden="true"
      style={{ '--h': h, width: size, height: size }}>
      {Icon ? <Icon size={Math.round(size * 0.5)} /> : initials(name)}
    </span>
  );
}
