import { useState } from 'react';
import { Plus, UserMinus, X } from 'lucide-react';
import JoinLinkPanel from './JoinLinkPanel';
import IconButton from '../../components/ui/IconButton';
import Select from '../../components/ui/Select';
import Notice from '../../components/ui/Notice';
import Section from '../../components/ui/Section';
import { useListMotion } from '../../lib/useListMotion';
import { setClassMember } from '../content/contentApi';
import { classEnv as t, errors } from '../../i18n/he';
import styles from './classEnv.module.css';

// The members of ONE class. Names come from the course enrolment list (same source as before).
// `adding` opens the picker (driven by the header's add-student icon).
export default function ClassStudents({ classId, memberIds, students, adding, onCloseAdd, onChanged }) {
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const motion = useListMotion(memberIds);
  const nameOf = (id) => students.find((s) => s.id === id)?.full_name ?? '—';
  const candidates = students.filter((s) => !memberIds.includes(s.id));

  async function run(fn) {
    setBusy(true); setError('');
    const { error: err } = await fn();
    if (err) { setBusy(false); setError(errors.generic); return false; }
    await onChanged();
    setBusy(false);
    return true;
  }

  return (
    <div className={styles.stack}>
      {error && <Notice tone="error">{error}</Notice>}
      {adding && (
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <span>{t.addStudents}</span>
            <IconButton icon={X} label={t.close} onClick={onCloseAdd} />
          </div>
          <div className={styles.addStack}>
            {candidates.length > 0 && (
              <section className={styles.addRow} aria-label={t.fromCourse}>
                <Select label={t.pickStudent} value={pick} placeholder="" onChange={(e) => setPick(e.target.value)}
                  options={candidates.map((s) => ({ value: s.id, label: s.full_name }))} />
                <IconButton icon={Plus} label={t.add} variant="primary" disabled={!pick} loading={busy}
                  onClick={async () => { if (await run(() => setClassMember(classId, pick, true))) setPick(''); }} />
                <p className={styles.hint}>{t.moveNote}</p>
              </section>
            )}
            <JoinLinkPanel classId={classId} />
          </div>
        </div>
      )}
      {memberIds.length === 0 ? <p className={styles.quiet}>{t.noStudents}</p> : (
        <Section.List>
          {memberIds.map((id) => (
            <li key={id} className={`${styles.memberRow} ${motion.cls(id)}`}>
              <span className={styles.memberName}>{nameOf(id)}</span>
              <IconButton icon={UserMinus} label={t.removeStudent(nameOf(id))} disabled={busy}
                onClick={() => motion.leave(id, () => run(() => setClassMember(classId, id, false)))} />
            </li>
          ))}
        </Section.List>
      )}
    </div>
  );
}
