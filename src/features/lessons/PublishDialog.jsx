import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Badge from '../../components/ui/Badge';
import { fetchAvailabilityContext, publishVersion, setEarlyAccess } from './lessonsApi';
import { classLabel } from '../classes/classKind';
import { availableClassIds, classStates, distinctStudents } from './availability';
import { errors, lessons as t, lessonsUx as u, privateStudent as ps } from '../../i18n/he';
import styles from './lessons.module.css';

// One publish flow for the quick publish and the lesson page. Publishing a version never changes who can see it
// (that is decided per class by topic progress or early access); this dialog only shows the real situation and may add
// early access. It never removes existing access. Partial failure is explicit and the retry never re-publishes.
// lesson: { id, title, course_id, topics: [{topic_id}], published_version_id }
export default function PublishDialog({ open, lesson, versionId, onClose, onPublished }) {
  const [ctx, setCtx] = useState(null); // { classes, topics, statuses, early } | 'error'
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState(false); // step 1 done: the retry must not publish again
  const [failed, setFailed] = useState([]); // class ids whose early access failed
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setCtx(null); setPicked(new Set()); setPublished(false); setFailed([]); setError(null);
    fetchAvailabilityContext().then(({ data, error: e }) => { if (alive) setCtx(e ? 'error' : data); });
    return () => { alive = false; };
  }, [open, lesson?.id]);

  const view = useMemo(() => {
    if (!ctx || ctx === 'error' || !lesson) return null;
    const classes = ctx.classes.filter((c) => c.course_id === lesson.course_id);
    const early = ctx.early.filter((e) => e.lesson_id === lesson.id).map((e) => e.class_id);
    const states = classStates({
      lessonTopicIds: (lesson.topics ?? []).map((x) => x.topic_id),
      topics: ctx.topics.filter((x) => x.course_id === lesson.course_id),
      statuses: ctx.statuses, classes, early,
    });
    return { classes, states };
  }, [ctx, lesson]);

  const noTopics = lesson && (lesson.topics ?? []).length === 0;
  const will = view ? new Set([...availableClassIds(view.states), ...picked]) : new Set();

  async function run() {
    setBusy(true); setError(null);
    if (!published) {
      const { data, error: e } = await publishVersion(versionId);
      if (e || (data && data.ok === false)) {
        setBusy(false);
        return setError(e ? errors.generic : (t.publishReasons[data.reason] ?? t.reasons[data.reason] ?? errors.generic));
      }
      setPublished(true); onPublished?.(lesson.id);
    }
    const todo = published ? failed : [...picked];
    const bad = [];
    for (const id of todo) {
      const { data, error: e } = await setEarlyAccess(lesson.id, id, true);
      if (e || (data && data.ok === false)) bad.push(id);
    }
    setBusy(false); setFailed(bad);
    if (bad.length === 0) onClose(true);
  }

  const partial = published && failed.length > 0;
  const names = view ? failed.map((id) => view.classes.find((c) => c.id === id)?.title).filter(Boolean).join(', ') : '';
  const summaryCount = will.size;

  return (
    <ConfirmDialog open={open} title={u.pub.title} onCancel={() => onClose(published)} busy={busy}
      cancelLabel={published ? u.pub.close : undefined}
      confirmLabel={noTopics || ctx === 'error' ? null : partial ? u.pub.retry : u.pub.confirm}
      confirmDisabled={!view} onConfirm={run}>
      {noTopics ? (
        <p className={styles.pubIntro}>{u.needTopics} <Link to={`/teacher/lessons/${lesson.id}?tab=topics`}>{u.goToTopics}</Link></p>
      ) : (
        <>
          <p className={styles.pubIntro}>{u.pub.intro}</p>
          {ctx === 'error' && <p className={styles.pubError} role="alert">{u.pub.loadFailed}</p>}
          {view && (view.classes.length === 0 ? <p className={styles.muted}>{u.pub.noClasses}</p> : (
            <ul className={styles.pubList} aria-label={u.pub.classes}>
              {view.classes.map((c) => {
                const s = view.states.get(c.id);
                const n = (c.members ?? []).length;
                return (
                  <li key={c.id} className={styles.pubRow}>
                    {s === 'none' ? (
                      <label className={styles.check}>
                        <input type="checkbox" aria-label={`${u.pub.giveEarly}: ${classLabel(c, ps.badge)}`} checked={picked.has(c.id)} disabled={busy || published}
                          onChange={(e) => setPicked((p) => { const x = new Set(p); if (e.target.checked) x.add(c.id); else x.delete(c.id); return x; })} />
                        <span className={styles.pubName}>{classLabel(c, ps.badge)}</span>
                        <span className={styles.pubCount}>{u.pub.students(n)}</span>
                      </label>
                    ) : (
                      <>
                        <span className={styles.pubName}>{classLabel(c, ps.badge)} <span className={styles.pubCount}>{u.pub.students(n)}</span></span>
                        <Badge tone={s === 'open' ? 'mint' : 'lavender'}>{s === 'open' ? u.pub.stateOpen : u.pub.stateEarly}</Badge>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          ))}
          {view && view.classes.length > 0 && !partial && (
            <p className={styles.pubSummary}>{summaryCount === 0 ? u.pub.nobody : u.pub.summary(distinctStudents(view.classes, will), will.size)}</p>
          )}
          {partial && <p className={styles.pubError} role="alert">{u.pub.partial(names)}</p>}
          {error && <p className={styles.pubError} role="alert">{error}</p>}
        </>
      )}
    </ConfirmDialog>
  );
}
