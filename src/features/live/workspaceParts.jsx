import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronsDown, ChevronsUp, CloudOff, Flag, Minus, NotebookPen, Pause, X } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import { DragHandle, arrayMove, useDragSort } from '../../components/ui/DragSort';
import { live as t, liveBoard as tb } from '../../i18n/he';
import styles from './live.module.css';

const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

// The terminal's height: dragged on the splitter (mouse, finger or pen), minimised to its head row, or made large.
// Kept per device. mode: 'normal' | 'min' | 'max'.
export function useTerminalSize(key, { initial = 220, initialMode = 'normal' } = {}) {
  const [height, setHeight] = useState(() => read(`live.term.${key}.h`, initial));
  const [mode, setModeRaw] = useState(() => read(`live.term.${key}.m`, initialMode));
  const [dragging, setDragging] = useState(false);
  const box = useRef(null); // the work area (editor + terminal)
  useEffect(() => { write(`live.term.${key}.h`, height); }, [key, height]);
  const setMode = useCallback((m) => { setModeRaw(m); write(`live.term.${key}.m`, m); }, [key]);
  const onPointerDown = useCallback((e) => {
    const el = box.current;
    if (!el) return;
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    setDragging(true);
    if (mode !== 'normal') setMode('normal');
    const move = (ev) => {
      const h = rect.bottom - ev.clientY - 6;
      setHeight(Math.round(Math.max(90, Math.min(rect.height - 110, h))));
    };
    const up = () => { setDragging(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, [mode, setMode]);
  const onKeyDown = useCallback((e) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); setHeight((h) => h + 24); }
    if (e.key === 'ArrowDown') { e.preventDefault(); setHeight((h) => Math.max(90, h - 24)); }
  }, []);
  const style = mode === 'min' ? { height: 48 } : mode === 'max' ? { height: '70%' } : { height };
  return { box, mode, setMode, dragging, style, splitter: { onPointerDown, onKeyDown } };
}

export function Splitter({ size }) {
  return (
    <div className={styles.splitter} role="separator" aria-orientation="horizontal" aria-label={t.resize} tabIndex={0}
      data-drag={size.dragging || undefined} {...size.splitter} />
  );
}

export function TermSizeButtons({ size }) {
  return (
    <>
      {size.mode !== 'max' && <IconButton icon={ChevronsUp} label={t.terminalMax} onClick={() => size.setMode('max')} />}
      {size.mode !== 'normal' && <IconButton icon={size.mode === 'max' ? ChevronsDown : ChevronsUp} label={t.terminalRestore} onClick={() => size.setMode('normal')} />}
      {size.mode !== 'min' && <IconButton icon={Minus} label={t.terminalMin} onClick={() => size.setMode('min')} />}
    </>
  );
}

// font size per device and per mode (normal / projection), in px
export function useFontSize(key, initial) {
  const [sizes, setSizes] = useState({});
  const size = sizes[key] ?? read(`live.font.${key}`, initial);
  const change = (d) => {
    const next = Math.max(11, Math.min(40, size + d));
    write(`live.font.${key}`, next);
    setSizes((m) => ({ ...m, [key]: next }));
  };
  return [size, change];
}

export function LangChip({ language }) {
  return <span className={styles.langChip} data-lang={language}>{language === 'csharp' ? 'C#' : 'Java'}</span>;
}

// The examples as compact tabs. markTeacher: the student's view marks the example the teacher is on.
export function ExampleTabs({ items, activeId, onSelect, teacherId = null, renaming = null, onRename = null }) {
  const listRef = useRef(null);
  useEffect(() => {
    const el = listRef.current?.querySelector('[aria-selected="true"]');
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);
  return (
    <div className={styles.tabs} role="tablist" ref={listRef} aria-label={t.name}>
      {items.map((it, i) => {
        const name = it.title || (it.kind === 'board' ? tb.boardN(items.slice(0, i + 1).filter((x) => x.kind === 'board').length) : t.exampleN(i + 1));
        const on = it.id === activeId;
        return (
          <button key={it.id} type="button" role="tab" aria-selected={on} className={styles.tab} title={name}
            data-teacher={teacherId && teacherId === it.id && !on ? 'true' : undefined} onClick={() => onSelect(it.id)}>
            <span className={styles.tabNum}>{i + 1}</span>
            {renaming === it.id && onRename
              ? <RenameInput initial={it.title} onDone={onRename} />
              : <span className={styles.tabName}>{name}</span>}
            {items.some((x) => x.language !== items[0].language) && <LangChip language={it.language} />}
          </button>
        );
      })}
    </div>
  );
}

function RenameInput({ initial, onDone }) {
  const [v, setV] = useState(initial ?? '');
  const done = useRef(false);
  const finish = (val) => { if (done.current) return; done.current = true; onDone(val); };
  return (
    <input className={styles.tabInput} value={v} autoFocus maxLength={80} aria-label={t.rename}
      onClick={(e) => e.stopPropagation()} onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') finish(v); if (e.key === 'Escape') finish(null); }}
      onBlur={() => finish(v)} />
  );
}

// The order of the examples: drag by the three-bar handle (✅ Yoav: drag only, no arrows)
export function ArrangeExamples({ items, onMove, onClose }) {
  const sort = useDragSort((_, from, to) => onMove(arrayMove(items, from, to)));
  return (
    <div className={styles.arrangePop} role="dialog" aria-label={t.arrange}>
      <div className={styles.arrangeHead}><span>{t.arrange}</span><IconButton icon={X} label={t.arrangeDone} onClick={onClose} /></div>
      <ol className={styles.arrangeList}>
        {items.map((it, i) => {
          const s = sort.item('', i);
          const name = it.title || (it.kind === 'board' ? tb.boardN(items.slice(0, i + 1).filter((x) => x.kind === 'board').length) : t.exampleN(i + 1));
          return (
            <li key={it.id} ref={s.ref} data-sort={s['data-sort']} style={s.style} className={styles.arrangeRow}>
              <DragHandle sort={sort} index={i} count={items.length} label={name} />
              <span>{name}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function StatusPill({ status, conn }) {
  const st = conn === 'offline' && (status === 'live' || status === 'paused') ? 'offline' : status;
  const text = st === 'offline' ? t.conn.offline : t.status[status];
  return (
    <span className={styles.pill} data-st={st} title={st === 'offline' ? t.conn.offline : t.broadcast[status]} role="status">
      {st === 'live' ? <span className={styles.liveDot} aria-hidden="true" /> : st === 'paused' ? <Pause size={14} aria-hidden="true" />
        : st === 'offline' ? <CloudOff size={14} aria-hidden="true" /> : st === 'ended' ? <Flag size={14} aria-hidden="true" /> : <NotebookPen size={14} aria-hidden="true" />}
      <span className={styles.pillText}>{text}</span>
    </span>
  );
}

