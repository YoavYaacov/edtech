import { useId, useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { filterLessons, mainsOf, subsOf, suggestLessons, unitsOf } from './lessonPicker';
import { unitHue } from '../../lib/topicColors';
import { board as t } from '../../i18n/he';
import styles from './LessonPicker.module.css';

// "Link a lesson" in the board form. A field that opens an inline list with search, a filter by unit and two shortcuts.
// Same title-on-frame look as the other fields. Selecting closes the list.
export default function LessonPicker({ label, value, lessons, topics = [], statusMap = null, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [unitId, setUnitId] = useState('');
  const [mainId, setMainId] = useState('');
  const [subId, setSubId] = useState('');
  const listId = useId();
  const units = useMemo(() => unitsOf(topics), [topics]);
  // one pastel hue per unit (same colours as the question picker); its main / sub topics take the chosen unit's hue
  const hueOf = useMemo(() => new Map(units.map((u, i) => [u.id, unitHue(i)])), [units]);
  const tint = { '--h': hueOf.get(unitId) ?? 262 };
  const mains = useMemo(() => mainsOf(topics, unitId), [topics, unitId]);
  const subs = useMemo(() => subsOf(topics, unitId, mainId), [topics, unitId, mainId]);
  const shown = useMemo(() => filterLessons(lessons, topics, { query, unitId, mainId, subId }), [lessons, topics, query, unitId, mainId, subId]);
  const pickUnit = (id) => { setUnitId(id); setMainId(''); setSubId(''); };
  const pickMain = (id) => { setMainId(id); setSubId(''); };
  const { learning, next } = useMemo(() => suggestLessons(lessons, topics, statusMap), [lessons, topics, statusMap]);
  const current = lessons.find((l) => l.id === value);
  const pick = (id) => { onChange(id); setOpen(false); };
  const shortcuts = [learning && { key: 'l', tag: t.lessonLearning, lesson: learning }, next && { key: 'n', tag: t.lessonNext, lesson: next }].filter(Boolean);

  return (
    <div className={styles.field} data-open={open || undefined}>
      <div className={styles.frame}>
        <span className={styles.label}>{label}</span>
        <button type="button" className={styles.trigger} aria-expanded={open} aria-controls={listId} aria-label={`${label}: ${current?.title ?? t.noLink}`}
          onClick={() => setOpen((o) => !o)}>
          <span className={current ? '' : styles.placeholder}>{current?.title ?? t.noLink}</span>
          <ChevronDown size={16} className={styles.chev} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div id={listId} className={styles.sheet}>
          {shortcuts.length > 0 && (
            <div className={styles.shortcuts}>
              {shortcuts.map((s) => (
                <button key={s.key} type="button" className={styles.shortcut} data-kind={s.key} data-on={value === s.lesson.id || undefined} onClick={() => pick(s.lesson.id)}>
                  <span>{s.lesson.title}</span><small>{s.tag}</small>
                </button>
              ))}
            </div>
          )}
          <label className={styles.search}>
            <Search size={16} aria-hidden="true" />
            <input type="search" value={query} placeholder={t.lessonSearch} aria-label={t.lessonSearch} onChange={(e) => setQuery(e.target.value)} />
          </label>
          {units.length > 1 && (
            <div className={styles.chips} role="group" aria-label={t.lessonUnits}>
              <button type="button" className={styles.chip} aria-pressed={unitId === ''} onClick={() => pickUnit('')}>{t.lessonAll}</button>
              {units.map((u) => (
                <button key={u.id} type="button" className={`${styles.chip} ${styles.unit}`} style={{ '--h': hueOf.get(u.id) }} aria-pressed={unitId === u.id} onClick={() => pickUnit(unitId === u.id ? '' : u.id)}>{u.title}</button>
              ))}
            </div>
          )}
          {mains.length > 1 && (
            <div className={`${styles.chips} ${styles.tinted}`} style={tint} role="group" aria-label={t.lessonMains}>
              {mains.map((m) => (
                <button key={m.id} type="button" className={`${styles.chip} ${styles.main}`} aria-pressed={mainId === m.id} onClick={() => pickMain(mainId === m.id ? '' : m.id)}>{m.title}</button>
              ))}
            </div>
          )}
          {subs.length > 0 && (
            <div className={`${styles.chips} ${styles.tinted} ${styles.tintedSoft}`} style={tint} role="group" aria-label={t.lessonSubs}>
              {subs.map((x) => (
                <button key={x.id} type="button" className={`${styles.chip} ${styles.sub}`} aria-pressed={subId === x.id} onClick={() => setSubId(subId === x.id ? '' : x.id)}>{x.title}</button>
              ))}
            </div>
          )}
          <ul className={styles.list} role="radiogroup" aria-label={label}>
            <li><label className={styles.item}><input type="radio" name={listId} checked={!value} onChange={() => pick('')} /><span>{t.noLink}</span></label></li>
            {shown.map((l) => (
              <li key={l.id}><label className={styles.item} data-on={value === l.id || undefined}><input type="radio" name={listId} checked={value === l.id} onChange={() => pick(l.id)} /><span>{l.title}</span></label></li>
            ))}
            {shown.length === 0 && <li className={styles.empty}>{t.lessonNone}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
