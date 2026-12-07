import BackLink from './BackLink';
import styles from './PageHeader.module.css';

// back: { to, label } — a quiet link to the parent screen, above the title
export default function PageHeader({ title, subtitle, actions, back }) {
  return (
    <header className={styles.header}>
      <div>
        {back && <BackLink to={back.to} className={styles.back}>{back.label}</BackLink>}
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
