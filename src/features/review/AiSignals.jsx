import { useEffect, useMemo, useState } from 'react';
import { Bot, CheckCircle2, ChevronLeft, ChevronRight, History, Pause, Play } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import CodeEditor from '../../components/code/CodeEditor';
import { useTooltip } from '../../components/ui/Tooltip';
import { aiSignalsText as t, formatDateTime } from '../../i18n/he';
import styles from './review.module.css';

// M18: teacher-only AI-use signals for one answer (aiSignals.js), and the replay of how the answer was written.
export const AI_TONE = { low: 'mint', medium: 'butter', high: 'rose' };

export function AiSummaryChip({ summary }) {
  const tip = useTooltip(t.summaryTip);
  if (!summary) return null;
  return (
    <span className={styles.aiUseChip} data-tone={AI_TONE[summary.level]} tabIndex={0} data-testid="ai-summary" {...tip.triggerProps}>
      <Bot size={14} aria-hidden="true" /> {t.summary(t.levels[summary.level], summary.withSigns ?? 0, summary.total)}
      {tip.node}
    </span>
  );
}

// The chip under the answer: level + number of signals; a click shows the reasons, what looks fine, and the counters.
export function AiSignalsChip({ result, activity, canReplay, replayOpen, onReplay }) {
  const [open, setOpen] = useState(false);
  const tip = useTooltip(t.chipTip);
  if (!result) return null;
  const level = t.levels[result.level];
  const a = activity;
  const v2 = a && (a.typed_chars ?? 0) + (a.q_paste_chars ?? 0) + (a.app_paste_chars ?? 0) + (a.ext_pasted_chars ?? 0) > 0;
  return (
    <>
      <button type="button" className={styles.aiUseChip} data-tone={AI_TONE[result.level]} aria-expanded={open}
        aria-controls="ai-signals-panel" data-testid="ai-signals-chip" {...tip.triggerProps}
        onClick={(e) => { tip.triggerProps.onClick?.(e); setOpen((v) => !v); }}>
        <Bot size={14} aria-hidden="true" /> {t.chip(level, result.reasons.length)}
      </button>
      {tip.node}
      {canReplay && (
        <IconButton icon={History} label={t.replay} className={styles.replayBtn} aria-pressed={replayOpen} onClick={onReplay} data-testid="replay-open" />
      )}
      {open && (
        <div id="ai-signals-panel" className={styles.aiUsePanel} data-tone={AI_TONE[result.level]} data-testid="ai-signals-panel">
          <strong>{t.title}</strong>
          {result.reasons.length ? (
            <ul>{result.reasons.map((r, i) => (
              <li key={i}><span className={styles.familyTag}>{t.families[r.family]}</span> {r.text}</li>
            ))}</ul>
          ) : <p>{t.none}</p>}
          {result.legit.length > 0 && (
            <>
              <strong className={styles.legitTitle}><CheckCircle2 size={14} aria-hidden="true" /> {t.legitTitle}</strong>
              <ul className={styles.legitList}>{result.legit.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </>
          )}
          {result.notes?.length > 0 && (
            <>
              <strong className={styles.notesTitle}>{t.notesTitle}</strong>
              <ul className={styles.legitList}>{result.notes.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </>
          )}
          {v2 && <p className={styles.muted}>{t.numbers({ typed: a.typed_chars ?? 0, q: a.q_paste_chars ?? 0, app: a.app_paste_chars ?? 0, ext: a.ext_pasted_chars ?? 0 })}</p>}
          <p className={styles.muted}>{t.note}</p>
        </div>
      )}
    </>
  );
}

// Step through the snapshots: starter code → each snapshot → the submitted answer.
export function AnswerReplay({ snapshots, starter, final, language, isCode }) {
  const frames = useMemo(() => {
    const out = [{ label: t.replayStart, content: starter ?? '' }];
    for (const s of snapshots ?? []) out.push({ label: formatDateTime(s.taken_at), content: s.content });
    if ((final ?? '') !== out[out.length - 1].content) out.push({ label: t.replayFinal, content: final ?? '' });
    return out;
  }, [snapshots, starter, final]);
  const [i, setI] = useState(frames.length - 1);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => setI((x) => {
      if (x >= frames.length - 1) { setPlaying(false); return x; }
      return x + 1;
    }), 900);
    return () => clearInterval(id);
  }, [playing, frames.length]);
  if (frames.length < 2) return <p className={styles.muted} data-testid="replay-empty">{t.noReplay}</p>;
  const cur = frames[Math.min(i, frames.length - 1)];
  const delta = i > 0 ? squashLen(cur.content) - squashLen(frames[i - 1].content) : 0;
  return (
    <div className={styles.replay} data-testid="replay">
      <div className={styles.replayBar}>
        <IconButton icon={playing ? Pause : Play} label={playing ? t.pause : t.play}
          onClick={() => { if (!playing && i >= frames.length - 1) setI(0); setPlaying((v) => !v); }} />
        <IconButton icon={ChevronRight} label={t.prev} disabled={i === 0} onClick={() => { setPlaying(false); setI((x) => Math.max(0, x - 1)); }} />
        <input type="range" min={0} max={frames.length - 1} value={i} aria-label={t.replay} className={styles.replayRange}
          onChange={(e) => { setPlaying(false); setI(Number(e.target.value)); }} />
        <IconButton icon={ChevronLeft} label={t.next} disabled={i === frames.length - 1} onClick={() => { setPlaying(false); setI((x) => Math.min(frames.length - 1, x + 1)); }} />
      </div>
      <p className={styles.replayInfo} aria-live="polite">
        <span>{t.replayStep(i + 1, frames.length)} · {cur.label}</span>
        {i > 0 && <span className={styles.replayDelta} data-big={delta >= 100 ? 'true' : undefined}>{t.replayDelta(delta)}</span>}
      </p>
      {isCode
        ? <CodeEditor value={cur.content} readOnly minHeight="140px" language={language} label={t.replay} />
        : <pre className={styles.replayText}>{cur.content}</pre>}
    </div>
  );
}

const squashLen = (s) => String(s ?? '').replace(/\s+/g, '').length;
