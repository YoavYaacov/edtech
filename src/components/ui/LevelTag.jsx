import styles from './LevelTag.module.css';

// Topic level tag (unit / topic / sub-topic) in the hue of its unit: the unit is the strongest shade and each
// level below it a lighter one. Takes the hue from the nearest `.hued` ancestor (falls back to lavender).
export default function LevelTag({ level, children }) {
  return <span className={styles.tag} data-level={level}>{children}</span>;
}
