import styles from './Section.module.css';

// A titled block: small heading (+ optional link/action at the far end) and its content.
// Content that is a list should use <Section.List> so rows share one hairline-separated panel (no cards in cards).
export default function Section({ title, action, children, id }) {
  return (
    <section className={styles.section} aria-labelledby={id}>
      <div className={styles.head}>
        <h2 id={id} className={styles.title}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

Section.List = function SectionList({ children }) {
  // rows rise in one after another when the list first appears (motion.css)
  return <ul className={`${styles.list} motion-stagger`}>{children}</ul>;
};
