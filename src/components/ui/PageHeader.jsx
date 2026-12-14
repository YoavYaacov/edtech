import BackLink from './BackLink';
import { useArea } from '../../layouts/AreaContext';
import styles from './PageHeader.module.css';

// back: { to, label } — a quiet link to the parent screen, above the title
// Inside the app shell the title carries the area's icon in its colour (decorative: the menu already names the area).
export default function PageHeader({ title, subtitle, actions, back }) {
  const area = useArea();
  const Icon = area?.icon;
  return (
    <header className={styles.header}>
      <div>
        {back && <BackLink to={back.to} className={styles.back}>{back.label}</BackLink>}
        <h1 className={styles.title}>
          {Icon && <span className={styles.areaIcon} aria-hidden="true"><Icon size={20} /></span>}
          {title}
        </h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
