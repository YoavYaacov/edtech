import { useState } from 'react';
import { Link2 } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import Select from '../../components/ui/Select';
import Notice from '../../components/ui/Notice';
import { taLinkGroup } from './classesApi';
import { errors, taSync as t } from '../../i18n/he';
import styles from './classEnv.module.css';

// Link THIS class to a TeacherApp group that is not opened in הבנתי yet (same RPC as the old course-level form).
export default function TaLinkClass({ courseId, classId, groups, onLinked }) {
  const [group, setGroup] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function link() {
    setBusy(true); setError('');
    const { data, error: err } = await taLinkGroup(courseId, group, classId);
    setBusy(false);
    if (err) return setError(errors.generic);
    if (!data?.ok) return setError(t.errors[data?.reason] ?? errors.generic);
    setGroup('');
    await onLinked?.();
  }
  return (
    <div className={styles.addRow} data-testid="ta-link-class">
      <Select label={t.groupPick} value={group} placeholder={t.groupPlaceholder} onChange={(e) => setGroup(e.target.value)}
        options={groups.map((g) => ({ value: g.id, label: `${g.name} · ${t.students(g.students)}` }))} />
      <IconButton icon={Link2} label={t.link} variant="primary" disabled={!group} loading={busy} onClick={link} />
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
