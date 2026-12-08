import { useMemo, useState } from 'react';
import Select from '../../components/ui/Select';
import Notice from '../../components/ui/Notice';
import Collapsible from '../../components/ui/Collapsible';
import { setTopicStatus } from '../content/contentApi';
import { classEnv as t, errors, studentMap } from '../../i18n/he';
import styles from './classEnv.module.css';

const STATUSES = ['not_learned', 'learning', 'learned'];

// What this class is learning: the study status of each lesson topic (level 2), grouped under its parent.
// Same RPC and meaning as the course page used before; the class is fixed by the environment.
export default function ClassTopics({ classId, topics, statuses, onChanged }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const groups = useMemo(() => {
    const live = topics.filter((x) => !x.is_archived);
    return live.filter((x) => !x.parent_id).map((p) => ({ parent: p, kids: live.filter((x) => x.parent_id === p.id) })).filter((g) => g.kids.length);
  }, [topics]);

  async function change(topicId, value) {
    setBusy(topicId); setError('');
    const { error: err } = await setTopicStatus(classId, topicId, value);
    if (err) setError(errors.generic); else await onChanged();
    setBusy('');
  }

  if (groups.length === 0) return <p className={styles.quiet}>{t.noTopics}</p>;
  return (
    <div className={styles.stack}>
      {error && <Notice tone="error">{error}</Notice>}
      {groups.map(({ parent, kids }) => (
        <Collapsible key={parent.id} variant="plain" title={parent.title} meta={kids.length} defaultOpen={false}
          storageKey={`class-topics:${classId}:${parent.id}`}>
          <ul className={styles.topicList}>
            {kids.map((k) => (
              <li key={k.id} className={styles.topicRow}>
                <span className={styles.topicName}>{k.title}</span>
                <Select compact label={t.topicStatus(k.title)} value={statuses.get(k.id) ?? 'not_learned'}
                  disabled={busy === k.id} onChange={(e) => change(k.id, e.target.value)}
                  options={STATUSES.map((v) => ({ value: v, label: studentMap.status[v] }))} />
              </li>
            ))}
          </ul>
        </Collapsible>
      ))}
    </div>
  );
}
