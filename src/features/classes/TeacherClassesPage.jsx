import { useState } from 'react';
import HueAvatar from '../../components/ui/HueAvatar';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, GraduationCap, Plus, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import TextField from '../../components/ui/TextField';
import Select from '../../components/ui/Select';
import Notice from '../../components/ui/Notice';
import { createClass, fetchCourses } from '../content/contentApi';
import PageHeader from '../../components/ui/PageHeader';
import Section from '../../components/ui/Section';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import { fetchTeacherClasses } from './classesApi';
import { isRegularClass } from './classKind';
import { useTaChanges } from './TaChangesBanner';
import TaOpenClasses from './TaOpenClasses';
import IdentityBackupCard from './IdentityBackupCard';
import { classEnv, classes as ct, errors, nav, teacherClasses as t } from '../../i18n/he';
import styles from './classesList.module.css';

// Active classes (one click to the class), then — only when there are any — the TeacherApp classes not opened yet.
// A real sync matter (changes waiting for approval) is shown on the class it concerns, not as a banner.
function NewClass({ onClose }) {
  const navigate = useNavigate();
  const courses = useAsync(fetchCourses, []);
  const active = (courses.data ?? []).filter((c) => !c.is_archived);
  const [courseId, setCourseId] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const course = courseId || (active.length === 1 ? active[0].id : '');
  async function create(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { data, error: err } = await createClass(course, name.trim());
    setBusy(false);
    if (err) return setError(errors.generic);
    const id = typeof data === 'string' ? data : data?.id ?? data?.class_id;
    onClose();
    navigate(id ? `/teacher/classes/${id}` : '/teacher/classes');
  }
  return (
    <form className={styles.newForm} onSubmit={create}>
      {active.length !== 1 && (
        <Select label={classEnv.pickCourse} value={course} placeholder="" onChange={(e) => setCourseId(e.target.value)}
          options={active.map((c) => ({ value: c.id, label: c.title }))} />
      )}
      <TextField className={styles.nameField} label={classEnv.newClassName} value={name} maxLength={120} autoFocus
        onChange={(e) => setName(e.target.value)} />
      <IconButton type="submit" icon={Plus} label={classEnv.create} variant="primary" loading={busy} disabled={!course || !name.trim()} />
      <IconButton icon={X} label={classEnv.close} onClick={onClose} />
      {error && <Notice tone="error">{error}</Notice>}
    </form>
  );
}

export default function TeacherClassesPage() {
  const q = useAsync(async () => { const r = await fetchTeacherClasses(); return { ...r, data: r.data?.filter(isRegularClass) ?? r.data }; }, []);
  const [creating, setCreating] = useState(false);
  const taItems = useTaChanges();
  const pendingOf = (classId) => taItems.find((i) => i.key === classId);
  return (
    <>
      <PageHeader title={t.title} back={{ to: '/teacher', label: nav.teacherHome }}
        actions={!creating && <IconButton icon={Plus} label={classEnv.newClass} onClick={() => setCreating(true)} />} />
      {creating && <NewClass onClose={() => { setCreating(false); q.reload(); }} />}
      {q.status === 'loading' && <LoadingState />}
      {q.status === 'error' && <ErrorState message={errors.generic} onRetry={q.reload} />}
      {q.status === 'ready' && (
        <div className={styles.stack}>
          {q.data.length === 0 ? (
            <EmptyState icon={GraduationCap} title={t.empty} body={t.emptyBody}
              action={<Link to="/teacher/courses">{t.toCourses}</Link>} />
          ) : (
            <Section title={t.active} id="classes-active">
              <Section.List>
                {q.data.map((c) => {
                  const pending = pendingOf(c.id);
                  return (
                    <li key={c.id} className={styles.itemRow}>
                      <Link to={`/teacher/classes/${c.id}`} className={styles.link}>
                        <HueAvatar seed={c.id} icon={GraduationCap} shape="tile" />
                        <span className={styles.main}>
                          <span className={styles.title}>{c.title}</span>
                          <span className={styles.sub}>{[c.course?.title, ct.members(c.members.length)].filter(Boolean).join(' · ')}</span>
                        </span>
                        <ChevronLeft size={16} aria-hidden="true" />
                      </Link>
                      {pending && <Link to={pending.to} className={styles.pending}>{t.pendingChanges(pending.count)} · {t.review}</Link>}
                    </li>
                  );
                })}
              </Section.List>
            </Section>
          )}
          <TaOpenClasses onOpened={q.reload} />
          <IdentityBackupCard />
        </div>
      )}
    </>
  );
}
