import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow, Bot, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, ClipboardPaste, FileQuestion, Globe, History,
  Info, Keyboard, Palette, Pause, Play, ShieldCheck, Timer, TrendingUp, Users,
} from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import CodeEditor from '../../components/code/CodeEditor';
import { useTooltip } from '../../components/ui/Tooltip';
import { aiSignalsText as t, formatDateTime } from '../../i18n/he';
import styles from './review.module.css';

// M18: teacher-only AI-use signals for one answer (aiSignals.js), and the replay of how the answer was written.
// Minimal by design (Yoav, 28.12): colour + icons, words only in tooltips / screen-reader labels, animated in and out.
export const AI_TONE = { low: 'mint', medium: 'butter', high: 'rose' };
const FILLED = { low: 1, medium: 2, high: 3 };
const FAMILY_ICON = { process: ClipboardPaste, time: Timer, style: Palette, similar: Users, growth: TrendingUp };

// Three small bars, filled up to the level (1 low, 2 medium, 3 high), in the chip's colour.
export function LevelMeter({ level }) {
  return (
    <span className={styles.meter} aria-hidden="true">
      {[1, 2, 3].map((n) => <span key={n} className={styles.meterBar} data-on={n <= FILLED[level] || undefined} />)}
    </span>
  );
}

// An icon whose meaning lives in a tooltip (hover, focus, long-press) and in its accessible name.
export function TipIcon({ icon: Icon, label, size = 14, className = '', children }) {
  const tip = useTooltip(label);
  return (
    <span className={`${styles.tipIcon} ${className}`} role="img" aria-label={label} tabIndex={0} {...tip.triggerProps}>
      <Icon size={size} aria-hidden="true" />{children}
      {tip.node}
    </span>
  );
}

// Mounts on open, plays the closing animation, then unmounts (so a closed panel costs nothing and tests can see it go).
export function useAnimatedOpen(open, ms = 170) {
  const [mounted, setMounted] = useState(open);
  const timer = useRef(0);
  useEffect(() => {
    clearTimeout(timer.current);
    if (open) setMounted(true);
    else timer.current = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(timer.current);
  }, [open, ms]);
  return { mounted: mounted || open, state: open ? 'open' : 'closing' };
}

export function AiSummaryChip({ summary }) {
  const n = summary?.withSigns ?? 0;
  const label = summary ? t.summary(t.levels[summary.level], n, summary.total) : '';
  const tip = useTooltip(label);
  if (!summary) return null;
  return (
    <span className={styles.aiChip} data-tone={n ? AI_TONE[summary.level] : 'mint'} tabIndex={0} role="img" aria-label={label}
      data-testid="ai-summary" {...tip.triggerProps}>
      {n ? <><Bot size={15} aria-hidden="true" /><LevelMeter level={summary.level} /><span className={styles.aiCount}>{n}/{summary.total}</span></>
        : <ShieldCheck size={15} aria-hidden="true" />}
      {tip.node}
    </span>
  );
}

// The chip under the answer: colour + level bars + number of signals (or a green shield when there are none);
// a click opens the reasons, what looks fine, what could not be checked, and the counters.
export function AiSignalsChip({ result, activity, canReplay, replayOpen, onReplay }) {
  const [open, setOpen] = useState(false);
  const panel = useAnimatedOpen(open);
  const n = result?.reasons.length ?? 0;
  const label = result ? t.chip(t.levels[result.level], n) : '';
  const tip = useTooltip(label);
  if (!result) return null;
  const tone = n ? AI_TONE[result.level] : 'mint';
  const a = activity;
  const v2 = a && (a.typed_chars ?? 0) + (a.q_paste_chars ?? 0) + (a.app_paste_chars ?? 0) + (a.ext_pasted_chars ?? 0) > 0;
  return (
    <>
      <button type="button" className={styles.aiChip} data-tone={tone} aria-expanded={open} aria-label={label}
        aria-controls="ai-signals-panel" data-testid="ai-signals-chip" {...tip.triggerProps}
        onClick={(e) => { tip.triggerProps.onClick?.(e); setOpen((v) => !v); }}>
        {n ? <><Bot size={15} aria-hidden="true" /><LevelMeter level={result.level} /><span className={styles.aiCount}>{n}</span></>
          : <ShieldCheck size={15} aria-hidden="true" />}
      </button>
      {tip.node}
      {canReplay && (
        <IconButton icon={History} label={t.replay} className={styles.replayBtn} aria-pressed={replayOpen} onClick={onReplay} data-testid="replay-open" />
      )}
      {panel.mounted && (
        <div id="ai-signals-panel" className={styles.aiPanel} data-tone={tone} data-state={panel.state} data-testid="ai-signals-panel">
          <TipIcon icon={Info} label={t.note} className={styles.panelInfo} />
          <ul className={styles.sigList}>
            {result.reasons.map((r, i) => {
              const Icon = FAMILY_ICON[r.family] ?? Bot;
              return (
                <li key={`r${i}`} data-strength={r.strength >= 2 ? 'strong' : 'medium'} style={{ '--i': i }}>
                  <TipIcon icon={Icon} label={t.families[r.family]} className={styles.sigIcon} />
                  <span>{r.text}</span>
                </li>
              );
            })}
            {result.legit.map((x, i) => (
              <li key={`l${i}`} data-kind="ok" style={{ '--i': n + i }}>
                <TipIcon icon={CheckCircle2} label={t.legitTitle} className={styles.sigIcon} /><span>{x}</span>
              </li>
            ))}
            {(result.notes ?? []).map((x, i) => (
              <li key={`n${i}`} data-kind="unchecked" style={{ '--i': n + result.legit.length + i }}>
                <TipIcon icon={CircleDashed} label={t.notesTitle} className={styles.sigIcon} /><span>{x}</span>
              </li>
            ))}
          </ul>
          {v2 && (
            <div className={styles.counters}>
              <TipIcon icon={Keyboard} label={t.counters.typed}>{a.typed_chars ?? 0}</TipIcon>
              {(a.q_paste_chars ?? 0) > 0 && <TipIcon icon={FileQuestion} label={t.counters.q}>{a.q_paste_chars}</TipIcon>}
              {(a.app_paste_chars ?? 0) > 0 && <TipIcon icon={AppWindow} label={t.counters.app}>{a.app_paste_chars}</TipIcon>}
              <TipIcon icon={Globe} label={t.counters.ext} className={(a.ext_pasted_chars ?? 0) > 0 ? styles.counterHot : ''}>{a.ext_pasted_chars ?? 0}</TipIcon>
            </div>
          )}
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
          style={{ '--fill': `${(i / (frames.length - 1)) * 100}%` }}
          onChange={(e) => { setPlaying(false); setI(Number(e.target.value)); }} />
        <IconButton icon={ChevronLeft} label={t.next} disabled={i === frames.length - 1} onClick={() => { setPlaying(false); setI((x) => Math.min(frames.length - 1, x + 1)); }} />
        <span className={styles.replayStep} aria-live="polite" title={cur.label}>{t.replayStep(i + 1, frames.length)}</span>
        {i > 0 && (
          <span key={i} className={styles.replayDelta} data-big={delta >= 100 ? 'true' : undefined} data-sign={delta < 0 ? 'minus' : undefined}
            aria-label={t.replayDeltaLabel(delta)}>{t.replayDelta(delta)}</span>
        )}
      </div>
      <div key={i} className={styles.replayFrame}>
        {isCode
          ? <CodeEditor value={cur.content} readOnly minHeight="140px" language={language} label={t.replay} />
          : <pre className={styles.replayText}>{cur.content}</pre>}
      </div>
    </div>
  );
}

const squashLen = (s) => String(s ?? '').replace(/\s+/g, '').length;
