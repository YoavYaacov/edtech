import { useState } from 'react';
import { BookOpen, Check, ChevronDown, Play } from 'lucide-react';
import { useTooltip } from '../../components/ui/Tooltip';
import Reveal from '../../components/ui/Reveal';
import { lessonLibrary as t } from '../../i18n/he';
import styles from './lessonTree.module.css';

// The lesson library as a topic tree (teacher and student share it; only the lesson item differs).
// Each unit is a pastel card in its own hue that folds; its topics are small tiles in a grid, each listing its lessons.
//   tree          from buildLessonTree(): { units, loose }
//   renderLesson  (lesson) => <li>…</li>
//   looseTitle    heading of the lessons that have no usable topic (shown last, when there are any)
//   storageKey    every unit starts folded; a unit opened stays open for the session
//   headingLevel  level of the unit headings (tiles are one below)
//   expandAll     open every unit (while searching, so the matches show)
const readOpen = (key) => { try { return window.sessionStorage.getItem(key) === '1'; } catch { return false; } };
const writeOpen = (key, open) => { try { if (open) window.sessionStorage.setItem(key, '1'); else window.sessionStorage.removeItem(key); } catch { /* ignore */ } };

function Heading({ level, className, children }) {
  const Tag = `h${Math.min(6, Math.max(2, level))}`;
  return <Tag className={className}>{children}</Tag>;
}

function Branch({ node, renderLesson, level }) {
  return (
    <>
      {node.lessons.length > 0 && <ul className={styles.lessons}>{node.lessons.map((l) => renderLesson(l))}</ul>}
      {node.children.map((c) => (
        <div key={c.id} className={styles.sub}>
          <Heading level={level} className={styles.subTitle}>{c.title}</Heading>
          <Branch node={c} renderLesson={renderLesson} level={level + 1} />
        </div>
      ))}
    </>
  );
}

function Unit({ unit, renderLesson, storageKey, headingLevel, expandAll }) {
  const key = `${storageKey}:${unit.id}`;
  const [opened, setOpened] = useState(() => readOpen(key));
  const open = expandAll || opened;
  const toggle = () => { const next = !open; writeOpen(key, next); setOpened(next); };
  const bodyId = `lt-${storageKey}-${unit.id}`;
  return (
    <li className={`${styles.unit} hued`} style={{ '--h': unit.hue }} data-open={open}>
      <Heading level={headingLevel} className={styles.unitHeading}>
        <button type="button" className={styles.unitHead} data-press="tint" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
          <span className={styles.unitIcon} aria-hidden="true"><BookOpen size={18} /></span>
          <span className={styles.unitTitle}>{unit.title}</span>
          <span className={styles.count}>{t.count(unit.count)}</span>
          <ChevronDown size={20} className={styles.chev} aria-hidden="true" />
        </button>
      </Heading>
      <Reveal open={open} id={bodyId} items={`.${styles.tile}, .${styles.unitLessons} > li`}>
        <div className={styles.unitBody}>
          {unit.lessons.length > 0 && <ul className={`${styles.lessons} ${styles.unitLessons}`}>{unit.lessons.map((l) => renderLesson(l))}</ul>}
          {unit.children.length > 0 && (
            <div className={styles.grid}>
              {unit.children.map((c) => (
                <section key={c.id} className={styles.tile} aria-label={c.title}>
                  <Heading level={headingLevel + 1} className={styles.tileTitle}>{c.title}</Heading>
                  <Branch node={c} renderLesson={renderLesson} level={headingLevel + 2} />
                </section>
              ))}
            </div>
          )}
        </div>
      </Reveal>
    </li>
  );
}

export default function LessonTreeView({ tree, renderLesson, looseTitle, storageKey, headingLevel = 2, expandAll = false }) {
  const loose = tree.loose.length > 0
    ? { id: '_loose', title: looseTitle, hue: 220, lessons: tree.loose, children: [], count: tree.loose.length } : null;
  return (
    <ul className={styles.units}>
      {[...tree.units, ...(loose ? [loose] : [])].map((u) => (
        <Unit key={u.id} unit={u} renderLesson={renderLesson} storageKey={storageKey} headingLevel={headingLevel} expandAll={expandAll} />
      ))}
    </ul>
  );
}

// A lesson's title, and under it the topics it covers when it is linked to several (small tags, one line, they wrap).
// A numbered lesson (M27) shows its number first, in the unit's colour ("2.1 המחשב מקבל החלטות").
export function LessonName({ lesson }) {
  return (
    <span className={styles.name}>
      {lesson.lesson_number && <span className={styles.num} dir="ltr">{lesson.lesson_number}</span>}
      {lesson.title}
      {lesson.tags?.length > 0 && (
        <span className={styles.tags}>
          <span className="visually-hidden">{t.coversTopics}</span>
          {lesson.tags.map((tag) => <span key={tag} className={styles.tag}>{tag}</span>)}
        </span>
      )}
    </span>
  );
}

// A small coloured dot that says a lesson's state; the words are its tooltip and are read by screen readers.
export function StateDot({ tone, label }) {
  const tip = useTooltip(label);
  return (
    <span className={styles.dot} data-tone={tone} {...tip.triggerProps}>
      <span className="visually-hidden">{label}</span>
      {tip.node}
    </span>
  );
}

// The student's mark at the start of a lesson chip (M31): all in the unit's own colour (✅ Yoav 30.12: no colour that
// stands out). Not seen yet = the play mark (as before); opened = a half-filled circle ("started, not finished");
// completed = a check on a darker shade of the unit's colour. The shape carries the meaning, not the colour (red/green, 29.12).
// The words are its tooltip; the link's own label says them too.
function HalfCircle({ size = 14 }) {
  // the filled half is the start side in RTL (right), the way progress reads
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
    </svg>
  );
}
const MARK_ICON = { new: Play, opened: HalfCircle, done: Check };
export function LessonMark({ state = 'new', label, fresh = false }) {
  const tip = useTooltip(label);
  const Icon = MARK_ICON[state] ?? Play;
  return (
    <span className={`${styles.play}${fresh ? ' motion-done' : ''}`} data-view={state} aria-hidden="true" {...tip.triggerProps}>
      <Icon size={14} {...(state === 'done' ? { strokeWidth: 3 } : {})} />
      {tip.node}
    </span>
  );
}
