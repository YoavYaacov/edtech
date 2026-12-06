import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import styles from './PageHeader.module.css';

// back: { to, label } — a quiet link to the parent screen, above the title
export default function PageHeader({ title, subtitle, actions, back }) {
  return (
    <header className={styles.header}>
      <div>
        {back && <Link to={back.to} className={styles.back}><ChevronRight size={16} aria-hidden="true" />{back.label}</Link>}
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
