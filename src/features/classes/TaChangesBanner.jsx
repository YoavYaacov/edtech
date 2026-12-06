import { Link } from 'react-router-dom';
import Notice from '../../components/ui/Notice';
import { useAsync } from '../../lib/useAsync';
import { taPending } from './classesApi';
import { taSync as t } from '../../i18n/he';

// What differs between TeacherApp and the classes (changed students, unlinked groups) as plain items
// [{ key, text, to }]. Empty for anyone who is not the TeacherApp owner and when the lookup fails.
export function useTaChanges() {
  const q = useAsync(async () => {
    const { data, error } = await taPending();
    return { data: error || !data?.ok ? null : data, error: null };
  }, []);
  const d = q.data;
  if (!d) return [];
  const items = (d.classes ?? []).map((c) => ({ key: c.class_id, text: t.bannerClass(c.title, c.pending), to: `/teacher/classes/${c.class_id}?panel=sync`, count: c.pending }));
  if (d.unlinked_groups > 0) items.push({ key: 'groups', text: t.bannerGroups(d.unlinked_groups), to: '/teacher/classes' });
  return items;
}

// Kept for reuse; the classes screen now shows these on the class they concern (see TeacherClassesPage).
export default function TaChangesBanner() {
  const items = useTaChanges();
  if (items.length === 0) return null;
  return (
    <div data-testid="ta-banner" style={{ display: 'grid', gap: 'var(--space-2)', marginBlockEnd: 'var(--space-4)' }}>
      {items.map((i) => (
        <Notice key={i.key} tone="info" action={<Link to={i.to}>{t.review}</Link>}>{i.text}</Notice>
      ))}
    </div>
  );
}
