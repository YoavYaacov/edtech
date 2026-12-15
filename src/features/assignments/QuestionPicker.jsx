import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Check, ChevronUp, ListChecks, X } from 'lucide-react';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import DifficultyTag from '../../components/ui/DifficultyTag';
import IconButton from '../../components/ui/IconButton';
import { DragHandle, arrayMove, useDragSort } from '../../components/ui/DragSort';
import { useTooltip } from '../../components/ui/Tooltip';
import TextField from '../../components/ui/TextField';
import Markdown from '../../components/markdown/Markdown';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { fetchTopics } from '../content/contentApi';
import { fetchPickerPage, partCountOf, PICKER_PAGE } from '../questions/questionsApi';
import { descendantIds } from '../../lib/topicTree';
import { useAsync } from '../../lib/useAsync';
import { summarize } from './pickerSummary';
import { DIFFICULTY_STARS, unitHue, unitOf } from '../../lib/topicColors';
import { assignments as aT, questionLabels as QL, questionPicker as t } from '../../i18n/he';
import styles from './questionPicker.module.css';

const DIFFS = Object.keys(QL.difficulty);
const EMPTY = { unit: '', subs: [], difficulty: '' };


// M4 question picker. Filter first (unit → sub-topics, difficulty, search), then cards that show the QUESTION itself
// (Markdown + math) with a clamped height and "show more". A click on a card selects it; the selection lives here and
// survives every filter change. Results are server-paged, easiest first by default (or last updated first).
// Each unit has its own colour and its sub-topics show in a lighter shade of it; difficulty is a separate, starred row. The summary (count, spread, review, order) sits in a narrow
// side bar on desktop and a bottom bar on mobile. Nothing is written until "add": then the questions are added in order.
export default function QuestionPicker({ courseId, usedIds, nextPos, onAdd, onClose }) {
  const [searchText, setSearchText] = useState(''); const [search, setSearch] = useState('');
  const [f, setF] = useState(EMPTY);
  const [sel, setSel] = useState(() => new Map());            // id → { id, title, difficulty, topicIds }
  const [rows, setRows] = useState([]); const [total, setTotal] = useState(0);
  const [pageState, setPageState] = useState('loading');      // loading | ready | error | more
  const [open, setOpen] = useState(() => new Set());          // expanded card ids (never changes the selection)
  const [reviewOpen, setReviewOpen] = useState(false);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const [sort, setSort] = useState('difficulty');             // difficulty (easiest first) | recent
  const uid = useId();
  const seq = useRef(0);

  useEffect(() => { const h = setTimeout(() => setSearch(searchText), 350); return () => clearTimeout(h); }, [searchText]);
  const topicsQ = useAsync(() => fetchTopics(courseId), [courseId]);
  const topics = useMemo(() => (topicsQ.data ?? []).filter((x) => !x.is_archived), [topicsQ.data]);
  const topicsById = useMemo(() => new Map((topicsQ.data ?? []).map((x) => [x.id, x])), [topicsQ.data]);
  const units = topics.filter((x) => !x.parent_id);
  const subs = f.unit ? topics.filter((x) => x.parent_id === f.unit) : [];
  const hueOf = useMemo(() => new Map(units.map((u, i) => [u.id, unitHue(i)])), [units]);
  const topicIds = useMemo(() => {
    const roots = f.subs.length ? f.subs : f.unit ? [f.unit] : [];
    return [...new Set(roots.flatMap((r) => descendantIds(topics, r)))];
  }, [f.unit, f.subs, topics]);
  const key = `${search}|${f.difficulty}|${sort}|${topicIds.join(',')}|${usedIds.join(',')}`;
  const filters = { courseId, topicIds, difficulty: f.difficulty, status: 'active', search, excludeIds: usedIds, sort };

  async function load(from) {
    const mine = ++seq.current;
    setPageState(from === 0 ? 'loading' : 'more');
    const { data, error, count } = await fetchPickerPage(filters, from);
    if (mine !== seq.current) return; // a newer filter won
    if (error) { setPageState('error'); return; }
    setRows((r) => (from === 0 ? data : [...r, ...data])); setTotal(count ?? data.length); setPageState('ready');
  }
  // reload from the first page whenever a filter changes (the selection is untouched)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(0); }, [key]);

  const toggle = (q) => setSel((m) => {
    const n = new Map(m);
    if (n.has(q.id)) n.delete(q.id);
    else n.set(q.id, { id: q.id, title: q.title, difficulty: q.difficulty, topicIds: (q.question_topics ?? []).map((x) => x.topic_id) });
    return n;
  });
  const order = [...sel.values()];
  const drag = useDragSort((_, from, to) => setSel((m) => new Map(arrayMove([...m.values()], from, to).map((x) => [x.id, x]))), { disabled: busy });
  const sum = useMemo(() => summarize(order, topicsById), [order, topicsById]);
  const hasFilters = Boolean(searchText || f.unit || f.difficulty);
  const reset = () => { setSearchText(''); setSearch(''); setF(EMPTY); };

  async function confirm() {
    setBusy(true); setMsg('');
    let ok = 0; const failed = [];
    for (const q of order) {
      // sequential: positions follow the teacher's order
      // eslint-disable-next-line no-await-in-loop
      const { error } = await onAdd(q.id, nextPos + ok);
      if (error) failed.push(q.id); else ok += 1;
    }
    setBusy(false);
    if (failed.length === 0) { onClose(true); return; }
    setSel((m) => new Map([...m].filter(([id]) => failed.includes(id))));
    setMsg(ok > 0 ? t.partial(ok, failed.length) : t.failed);
  }

  const topicName = (id) => (id ? topicsById.get(id)?.title : t.noTopic);
  const summaryPanel = (
    <div className={styles.summary}>
      <h3 className={styles.sumTitle}>{t.summary}</h3>
      <p className={styles.count} aria-live="polite">{t.selected(sum.total)}</p>
      {sum.total > 0 && (
        <>
          <ul className={styles.dist} aria-label={t.difficulty}>
            {sum.byDifficulty.map((d) => <li key={String(d.key)}><DifficultyTag value={d.key} /> {d.count}</li>)}
          </ul>
          <ul className={styles.dist}>
            {sum.byTopic.map((d) => <li key={String(d.key)}><span className={styles.distName}>{topicName(d.key)}</span> {d.count}</li>)}
          </ul>
          <ol className={styles.review} aria-label={t.review}>
            {order.map((q, i) => (
              <li key={q.id} className={styles.reviewRow} {...drag.item('', i)}>
                {order.length > 1 && <DragHandle sort={drag} index={i} count={order.length} label={q.title} disabled={busy} />}
                <span className={styles.reviewTitle}>{q.title}</span>
                <RemoveFromSelection title={q.title} disabled={busy} onClick={() => toggle(q)} />
              </li>
            ))}
          </ol>
        </>
      )}
      {msg && <p className={styles.err} role="alert">{msg}</p>}
      <div className={styles.sumActions}>
        <Button onClick={confirm} loading={busy} disabled={sum.total === 0}>{t.confirm(sum.total)}</Button>
        {sum.total > 0 && <Button variant="ghost" onClick={() => setSel(new Map())} disabled={busy}>{t.clearSelection}</Button>}
      </div>
    </div>
  );

  return (
    <div className={styles.root}>
      <div className={styles.head}>
        <h3 className={styles.title}>{t.title}</h3>
        <span className={styles.headActions}>
          {hasFilters && <Button variant="ghost" onClick={reset}>{t.clearFilters}</Button>}
          <Button variant="ghost" onClick={() => onClose(false)}>{t.close}</Button>
        </span>
      </div>
      <div className={styles.layout}>
        <div className={styles.main}>
          <div className={styles.filters}>
            <TextField label={t.search} type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            <div className={styles.group}>
              <span id={`${uid}-units`} className={styles.groupLabel}>{t.units}</span>
              <div role="group" aria-labelledby={`${uid}-units`} className={styles.chips}>
                <button type="button" className={styles.chip} aria-pressed={!f.unit} onClick={() => setF((v) => ({ ...v, unit: '', subs: [] }))}>{t.all}</button>
                {units.map((u) => {
                  const on = f.unit === u.id;
                  return (
                    <button key={u.id} type="button" className={`${styles.chip} ${styles.unit}`} style={{ '--h': hueOf.get(u.id) }} aria-pressed={on}
                      onClick={() => setF((v) => ({ ...v, unit: v.unit === u.id ? '' : u.id, subs: [] }))}>
                      {on && <Check size={14} aria-hidden="true" />}{u.title}
                    </button>
                  );
                })}
              </div>
            </div>
            {subs.length > 0 && (
              <div className={`${styles.subPanel} motion-fade-in`} style={{ '--h': hueOf.get(f.unit) }}>
                <span id={`${uid}-subs`} className={styles.groupLabel}>{t.subTopicsOf(topicsById.get(f.unit)?.title ?? '')}</span>
                <div role="group" aria-labelledby={`${uid}-subs`} className={styles.chips}>
                  {subs.map((s) => {
                    const on = f.subs.includes(s.id);
                    return (
                      <button key={s.id} type="button" className={`${styles.chip} ${styles.sub}`} aria-pressed={on}
                        onClick={() => setF((v) => ({ ...v, subs: v.subs.includes(s.id) ? v.subs.filter((x) => x !== s.id) : [...v.subs, s.id] }))}>
                        {on && <Check size={13} aria-hidden="true" />}{s.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className={styles.group}>
              <span id={`${uid}-diff`} className={styles.groupLabel}>{t.difficulty}</span>
              <div role="group" aria-labelledby={`${uid}-diff`} className={styles.chips}>
                <button type="button" className={`${styles.chip} ${styles.level}`} aria-pressed={!f.difficulty} onClick={() => setF((v) => ({ ...v, difficulty: '' }))}>{t.all}</button>
                {DIFFS.map((d) => (
                  <button key={d} type="button" className={`${styles.chip} ${styles.level}`} aria-pressed={f.difficulty === d}
                    onClick={() => setF((v) => ({ ...v, difficulty: v.difficulty === d ? '' : d }))}>
                    <span className={styles.stars} aria-hidden="true">{'★'.repeat(DIFFICULTY_STARS[d])}</span>{QL.difficulty[d]}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {pageState === 'loading' && <LoadingState />}
          {pageState === 'error' && <ErrorState message={t.loadError} onRetry={() => load(0)} />}
          {pageState !== 'loading' && pageState !== 'error' && rows.length === 0 && <p className={styles.muted}>{t.none}</p>}
          {(rows.length > 0 || !f.difficulty) && pageState !== 'loading' && (
            <div className={styles.listHead}>
              {rows.length > 0 ? <p className={styles.muted}>{t.shown(rows.length, total)}</p> : <span />}
              {!f.difficulty && rows.length > 1 && (
                <button type="button" className={styles.sortBtn} onClick={() => setSort((x) => (x === 'difficulty' ? 'recent' : 'difficulty'))}
                  aria-label={`${t.sortLabel}: ${sort === 'difficulty' ? t.sortEasy : t.sortRecent}`}>
                  <ArrowDownUp size={15} aria-hidden="true" />{sort === 'difficulty' ? t.sortEasy : t.sortRecent}
                </button>
              )}
            </div>
          )}
          <ul className={styles.cards}>
            {rows.map((q) => {
              const on = sel.has(q.id); const expanded = open.has(q.id);
              const topicId = q.question_topics?.[0]?.topic_id; const unitId = topicId ? unitOf(topicId, topicsById) : null;
              const topicTitle = topicId ? topicsById.get(topicId)?.title : null;
              return (
                <li key={q.id} className={styles.card} data-selected={on || undefined}>
                  <label className={styles.cardLabel}>
                    <input type="checkbox" className={styles.check} checked={on} onChange={() => toggle(q)} aria-label={t.selectCard(q.title)} />
                    <span className={styles.cardTop}>
                      <span className={styles.cardTitle}>{q.title}</span>
                      {topicTitle && hueOf.has(unitId) && <span className={styles.topicTag} style={{ '--h': hueOf.get(unitId) }}>{topicTitle}</span>}
                      <DifficultyTag value={q.difficulty} />
                      {partCountOf(q) > 0 && <Badge tone="lavender">{aT.partsCount(partCountOf(q))}</Badge>}
                      {q.status === 'draft' && <Badge tone="butter">{QL.status.draft}</Badge>}
                    </span>
                    <span className={styles.body} data-expanded={expanded || undefined}><Markdown>{q.body_md}</Markdown></span>
                  </label>
                  <button type="button" className={styles.more} aria-expanded={expanded}
                    onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n; })}>
                    {expanded ? t.showLess : t.showMore}
                  </button>
                </li>
              );
            })}
          </ul>
          {rows.length < total && pageState !== 'loading' && (
            <Button variant="secondary" loading={pageState === 'more'} onClick={() => load(rows.length)}>{t.loadMore} ({Math.min(PICKER_PAGE, total - rows.length)})</Button>
          )}
        </div>
        <aside className={styles.side} aria-label={t.summary}>{summaryPanel}</aside>
      </div>
      <div className={styles.bar}>
        <button type="button" className={styles.barBtn} aria-expanded={reviewOpen} onClick={() => setReviewOpen((o) => !o)}>
          <ListChecks size={18} aria-hidden="true" /><span>{t.selected(sum.total)}</span><ChevronUp size={18} aria-hidden="true" data-open={reviewOpen || undefined} />
        </button>
        <Button onClick={confirm} loading={busy} disabled={sum.total === 0}>{t.confirm(sum.total)}</Button>
        {reviewOpen && <div className={`${styles.sheet} motion-pop-in`}>{summaryPanel}</div>}
      </div>
    </div>
  );
}

// Small, quiet "remove" for one chosen question; the tooltip says exactly what it does (Yoav 14.12).
function RemoveFromSelection({ title, disabled, onClick }) {
  const tip = useTooltip(t.removeTip, { disabled });
  return (
    <button type="button" className={styles.removeBtn} aria-label={`${t.remove}: ${title}`} disabled={disabled} onClick={onClick} {...tip.triggerProps}>
      <X size={14} strokeWidth={2.5} aria-hidden="true" />
      {tip.node}
    </button>
  );
}
