import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Button from '../../components/ui/Button';
import Notice from '../../components/ui/Notice';
import Section from '../../components/ui/Section';
import Select from '../../components/ui/Select';
import { useAsync } from '../../lib/useAsync';
import { fetchCourses } from '../content/contentApi';
import { taGroups, taLinkGroup } from './classesApi';
import { errors, taSync as ts, teacherClasses as t } from '../../i18n/he';
import styles from './classesList.module.css';

// Classes that exist in TeacherApp but were not opened in הבנתי yet. Shown only when there are any (and only to the
// TeacherApp owner — for everyone else the bridge answers "not available" and this renders nothing).
// Opening = the existing ta_link_group call with no existing class: a new class named like the group, then synced.
function GroupRow({ group, courses, onOpened }) {
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function open() {
    setBusy(true); setError('');
    const { data, error: err } = await taLinkGroup(courseId, group.id, null);
    setBusy(false);
    if (err) { setError(errors.generic); return; }
    if (!data?.ok) { setError(ts.errors[data?.reason] ?? errors.generic); return; }
    await onOpened();
  }

  return (
    <li className={styles.openRow}>
      <span className={styles.main}>
        <span className={styles.title}>{group.name}</span>
        <span className={styles.sub}>{ts.students(group.students)}</span>
      </span>
      {courses.length > 1 && (
        <Select label={t.course} value={courseId} onChange={(e) => setCourseId(e.target.value)}
          options={courses.map((c) => ({ value: c.id, label: c.title }))} />
      )}
      <Button variant="outline" loading={busy} disabled={!courseId} onClick={open}>{busy ? t.opening : t.open}</Button>
      {error && <Notice tone="error" className={styles.rowError}>{error}</Notice>}
    </li>
  );
}

export default function TaOpenClasses({ onOpened }) {
  const groupsQ = useAsync(async () => taGroups(), []);
  const coursesQ = useAsync(() => fetchCourses(), []);
  const courses = (coursesQ.data ?? []).filter((c) => !c.is_archived);
  // transport failure is a real fault and is shown; "not available" (not the TeacherApp owner) is not a fault
  if (groupsQ.status === 'error') {
    return <Notice tone="error" action={<Button variant="ghost" icon={RefreshCw} onClick={groupsQ.reload}>{t.retry}</Button>}>{t.groupsFailed}</Notice>;
  }
  const data = groupsQ.data;
  if (groupsQ.status !== 'ready' || !data?.ok) return null;
  const open = (data.groups ?? []).filter((g) => !g.class_id);
  if (open.length === 0 || courses.length === 0) return null;
  return (
    <Section title={t.notOpened} id="classes-not-opened">
      <Section.List>
        {open.map((g) => (
          <GroupRow key={g.id} group={g} courses={courses} onOpened={async () => { groupsQ.reload(); await onOpened?.(); }} />
        ))}
      </Section.List>
    </Section>
  );
}
