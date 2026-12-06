import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Plus } from 'lucide-react';
import Collapsible from '../../components/ui/Collapsible';
import IconButton from '../../components/ui/IconButton';
import Notice from '../../components/ui/Notice';
import { createClass } from './contentApi';
import { classes as t, errors } from '../../i18n/he';
import styles from './content.module.css';

// The classes of a subject: a plain list that opens each class's own environment (/teacher/classes/:id),
// where students, join link, TeacherApp and deletion are handled. Creating a class stays here (it needs the course).
export default function ClassesPanel({ courseId, classes, onChanged }) {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function create(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true); setError('');
    const { error: err } = await createClass(courseId, name.trim());
    setBusy(false);
    if (err) return setError(errors.generic);
    setName(''); setAdding(false);
    await onChanged();
  }

  return (
    <Collapsible title={t.title} meta={classes.length || undefined} headingLevel={2} className={styles.panelCollapsible}
      storageKey={`course:${courseId}:classes`} defaultOpen={false} forceOpen={adding}
      actions={!adding && <IconButton icon={Plus} label={t.add} onClick={() => setAdding(true)} />}>
      {error && <Notice tone="error">{error}</Notice>}
      {adding && (
        <form className={styles.inlineForm} onSubmit={create}>
          <input className={styles.inlineInput} value={name} maxLength={120} placeholder={t.newPlaceholder} aria-label={t.newPlaceholder}
            autoFocus onChange={(e) => setName(e.target.value)} />
          <IconButton type="submit" icon={Plus} label={t.add} variant="primary" loading={busy} disabled={!name.trim()} />
        </form>
      )}
      {classes.length === 0 ? <p className={styles.muted}>{t.noClasses}</p> : (
        <ul className={styles.classList}>
          {classes.map((c) => (
            <li key={c.id}>
              <Link to={`/teacher/classes/${c.id}`} className={styles.classLink}>
                <span className={styles.className}>{c.title}</span>
                <span className={styles.muted}>{t.members(c.members.length)}</span>
                <ChevronLeft size={16} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Collapsible>
  );
}
