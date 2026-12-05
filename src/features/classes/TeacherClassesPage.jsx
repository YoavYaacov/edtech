import { Link } from 'react-router-dom';
import { ChevronLeft, GraduationCap } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Section from '../../components/ui/Section';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import { fetchTeacherClasses } from './classesApi';
import { useTaChanges } from './TaChangesBanner';
import TaOpenClasses from './TaOpenClasses';
import IdentityBackupCard from './IdentityBackupCard';
import { classes as ct, errors, nav, teacherClasses as t } from '../../i18n/he';
import styles from './classesList.module.css';

// Active classes (one click to the class), then — only when there are any — the TeacherApp classes not opened yet.
// A real sync matter (changes waiting for approval) is shown on the class it concerns, not as a banner.
export default function TeacherClassesPage() {
  const q = useAsync(() => fetchTeacherClasses(), []);
  const taItems = useTaChanges();
  const pendingOf = (classId) => taItems.find((i) => i.key === classId);
  return (
    <>
      <PageHeader title={t.title} back={{ to: '/teacher', label: nav.teacherHome }} />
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
