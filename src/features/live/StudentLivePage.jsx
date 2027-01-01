import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { EditorView } from '@codemirror/view';
import { ArrowRight, Copy, Crosshair, Eye, EyeOff, Hand, Play, Square, ZoomIn, ZoomOut } from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import CodeEditor from '../../components/code/CodeEditor';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { showToast } from '../../components/ui/Toast';
import { useLiveLesson } from './useLiveLesson';
import { compileErrorLines, createSender, diffOne, runSnapshot, snapshotLines, spacingFor } from './liveSync';
import { handLive, pushLiveCode, pushLiveRun, releaseLive } from './liveApi';
import { useJavaRun } from '../coderun/useJavaRun';
import { WriterBar } from './LiveControl';
import LiveTerminal from './LiveTerminal';
import { ExampleTabs, LangChip, Splitter, StatusPill, TermSizeButtons, useFontSize, useTerminalSize } from './workspaceParts';
import StudentBoard from './board/StudentBoard';
import QuestionSide from './board/QuestionSide';
import sideStyles from './board/side.module.css';
import { live as t, liveBoard as tb, liveControl as tc } from '../../i18n/he';
import styles from './live.module.css';

// The student's view of a live lesson (M28): watch only, unless the teacher gives this student the writing (M32): then
// the teacher's active example is edited and run here, and the whole class (the teacher too) sees it live. The code, the highlighted lines and the terminal follow the
// teacher. The student may scroll, copy and zoom on their own; scrolling stops following until "back to the teacher",
// and a code update never moves the view of a student who is reading another part. Works the same for a lesson that
// has ended (from the class's history), without the live parts.
export default function StudentLivePage() {
  const { lessonId } = useParams();
  const live = useLiveLesson(lessonId);
  const s = live.state;
  const navigate = useNavigate();
  if (!s) return live.error ? <ErrorState message={t.notFound} onRetry={live.reload} /> : <LoadingState fullPage />;
  if (!s.ok) return <ErrorState message={t.notFound} onRetry={() => navigate('/student/board')} />;
  return <Viewer live={live} />;
}

function Viewer({ live }) {
  const navigate = useNavigate();
  const { lesson, items } = live.state;
  const status = lesson.status;
  const teacherId = lesson.active_item_id ?? items[0]?.id;
  const [following, setFollowing] = useState(true);
  const [picked, setPicked] = useState(null);
  const viewId = following ? teacherId : picked ?? teacherId;
  const side = lesson.side ?? null;
  const [sideOpen, setSideOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 760);
  // a question the teacher puts beside the board or the code opens by itself (also on a phone); the eye closes it
  const sideQ = side?.q ?? null;
  const lastSideQ = useRef(sideQ);
  useEffect(() => { if (sideQ && sideQ !== lastSideQ.current) setSideOpen(true); lastSideQ.current = sideQ; }, [sideQ]);
  const item = items.find((x) => x.id === viewId) ?? items[0];
  const narrow = typeof window !== 'undefined' && window.innerWidth < 640;
  const [fontSize, changeFont] = useFontSize('student', narrow ? 13 : 15);
  const size = useTerminalSize('student', { initial: narrow ? 150 : 200 });
  const view = useRef(null);
  const scrollPos = useRef({ top: 0, left: 0 });
  const followRef = useRef(following);
  followRef.current = following;

  // ---------- writing the code (M32) ----------
  const control = lesson.control ?? null;
  const mine = status === 'live' && Boolean(control?.me);
  const writeId = mine ? teacherId : null;
  const [local, setLocal] = useState(null);           // { id, code } while this student writes
  const ackedW = useRef(null);                        // what the database holds: { id, code, rev }
  const limiter = useMemo(() => ({ next: 0, spacing: spacingFor(40) }), []);
  const sender = useMemo(() => createSender((itemId, v) => {
    const base = ackedW.current?.id === itemId ? ackedW.current : null;
    const d = base ? diffOne(base.code, v.code) : null;
    const patch = d ? { b: base.rev, f: d.f, t: d.t, i: d.i } : null;
    return pushLiveCode(itemId, v.code, v.at, v.hl, patch).then((res) => {
      if (!res.error && res.data?.ok) ackedW.current = { id: itemId, code: v.code, rev: res.data.rev };
      return res;
    });
  }, { interval: 400, limiter }), [limiter]);
  const runSender = useMemo(() => createSender((itemId, run) => pushLiveRun(itemId, run), { interval: 300, limiter }), [limiter]);
  useEffect(() => () => { sender.flush(); runSender.flush(); }, [sender, runSender]);
  const runCtx = useRef(null);
  const runner = useJavaRun({
    onChange: (snap) => { const c = runCtx.current; if (c && writeRef.current) runSender.push(c.itemId, runSnapshot(snap, c)); },
  });
  const writeRef = useRef(writeId);
  writeRef.current = writeId;
  const myRunning = runner.phase === 'starting' || runner.phase === 'running';
  const prevWrite = useRef(null);
  useEffect(() => {
    if (prevWrite.current === writeId) return;
    const had = prevWrite.current;
    prevWrite.current = writeId;
    if (writeId) {
      const it = items.find((x) => x.id === writeId);
      setLocal({ id: writeId, code: it?.code ?? '' });
      ackedW.current = { id: writeId, code: it?.code ?? '', rev: it?.rev ?? 0 };
      setFollowing(true); setPicked(null);
      if (!had) showToast(tc.gotControl);
    } else {
      sender.dispose();
      setLocal(null); ackedW.current = null; runCtx.current = null;
      if (myRunning) runner.stop();
      if (had && status === 'live') showToast(tc.lostControl);
    }
  }, [writeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [handBusy, setHandBusy] = useState(false);
  async function toggleHand() {
    const up = !control?.hand;
    setHandBusy(true);
    const res = await handLive(lesson.id, up);
    setHandBusy(false);
    if (res.error || res.data?.ok === false) { showToast(t.save.error, { kind: 'error' }); return; }
    if (up) showToast(tc.asked1);
    await live.reload();
  }
  async function giveBack() {
    await sender.flush();
    if (myRunning) await runner.stop();
    const res = await releaseLive(lesson.id);
    if (res.error || res.data?.ok === false) { showToast(t.save.error, { kind: 'error' }); return; }
    await live.reload();
  }

  // a student who scrolls, swipes or uses the keyboard inside the code stops following; the view is theirs until
  // they press "back to the teacher"
  const attach = useCallback((v) => {
    if (view.current === v) return;
    view.current = v;
    const el = v.scrollDOM;
    const stop = () => { if (followRef.current && status !== 'ended') setFollowing(false); };
    el.addEventListener('wheel', stop, { passive: true });
    el.addEventListener('touchmove', stop, { passive: true });
    el.addEventListener('keydown', (e) => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) stop(); });
    el.addEventListener('pointerdown', (e) => { if (e.target === el) stop(); });
    el.addEventListener('scroll', () => { scrollPos.current = { top: el.scrollTop, left: el.scrollLeft }; }, { passive: true });
  }, [status]);

  const writing = Boolean(mine && local && item?.id === local.id);
  const code = writing ? local.code : item?.code ?? '';
  const onWrite = (value) => {
    if (!writing) return;
    setLocal({ id: local.id, code: value });
    const v = view.current;
    const at = v ? v.state.doc.lineAt(v.state.selection.main.head).number : null;
    sender.push(local.id, { code: value, at, hl: item?.highlight ?? [] });
  };
  async function onRun() {
    if (!writing || myRunning || item.language !== 'java') return;
    await sender.flush();
    runCtx.current = { itemId: local.id, id: Math.random().toString(36).slice(2, 10), rev: ackedW.current?.rev ?? 0, startedAt: Date.now() };
    runner.run(local.code);
  }
  const at = item?.at_line ?? null;
  // keep a reading student's place when the code changes; bring a following student to the teacher's line
  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return undefined;
    const raf = requestAnimationFrame(() => {
      if (writing) return; // the writer's own cursor leads
      if (!followRef.current) {
        v.scrollDOM.scrollTop = scrollPos.current.top;
        v.scrollDOM.scrollLeft = scrollPos.current.left;
        return;
      }
      if (at && at <= v.state.doc.lines) {
        const pos = v.state.doc.line(at).from;
        v.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'nearest', yMargin: 48 }) });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [code, at, viewId, following, writing]);

  const select = (id) => {
    if (id === teacherId && status !== 'ended') { setFollowing(true); setPicked(null); return; }
    setFollowing(false); setPicked(id);
  };
  const backToTeacher = () => { setFollowing(true); setPicked(null); };
  async function copy() {
    try { await navigator.clipboard.writeText(code); showToast(t.copied); } catch { /* no clipboard */ }
  }

  const localRun = writing && runCtx.current?.itemId === item?.id && myRunning;
  const run = item?.run ?? null;
  const running = run && (run.st === 'starting' || run.st === 'running' || run.st === 'waiting');
  const termState = !run || run.st === 'idle' ? 'idle' : run.st === 'done' ? 'done' : run.st;
  const stale = !localRun && run?.st === 'done' && (item.rev ?? 0) > (run.rev ?? 0);
  const issues = useMemo(() => {
    if (!run || run.status !== 'COMPILE_ERROR' || run.w || stale) return null;
    const found = compileErrorLines([...snapshotLines(run).map((l) => l.text), run.exc ?? ''].join(''));
    return found.length ? found.map((x) => ({ line: x.line, ch: '!', text: x.text })) : null;
  }, [run, stale]);
  // a run that starts opens a minimised terminal once
  const opened = useRef(false);
  useEffect(() => { if (running && size.mode === 'min' && !opened.current) { opened.current = true; size.setMode('normal'); } }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!item) return <ErrorState message={t.notFound} />;
  const isBoard = item.kind === 'board';
  const banner = live.conn === 'offline' && status !== 'ended' ? { tone: 'offline', text: t.conn.offline }
    : status === 'paused' ? { tone: 'paused', text: t.pausedNote }
      : status === 'ended' ? { tone: 'ended', text: t.endedNote } : null;

  return (
    <div className={styles.shell} dir="rtl">
      <header className={styles.bar}>
        <IconButton icon={ArrowRight} label={t.close} onClick={() => navigate('/student/board')} />
        <div className={styles.titleBox}>
          <span className={`${styles.title} ${styles.titleStatic}`}>{t.title(lesson.title)}</span>
          <span className={styles.sub}>{!isBoard && <LangChip language={item.language} />} {lesson.class_title}{writing ? null : ` · ${t.watching}`}</span>
        </div>
        <StatusPill status={status} conn={live.conn} />
        <span className={styles.spacer} />
        <div className={styles.barGroup}>
          {side && <IconButton icon={sideOpen ? Eye : EyeOff} label={sideOpen ? tb.sideHide : tb.sideReveal} aria-pressed={sideOpen} onClick={() => setSideOpen((o) => !o)} />}
          {status === 'live' && control && !isBoard && !mine && (
            <IconButton icon={Hand} label={control.hand ? tc.cancelAsk : tc.ask} aria-pressed={Boolean(control.hand)} loading={handBusy}
              onClick={toggleHand} data-testid="live-hand" />
          )}
          {!isBoard && <IconButton icon={ZoomOut} label={t.fontDown} onClick={() => changeFont(-1)} />}
          {!isBoard && <IconButton icon={ZoomIn} label={t.fontUp} onClick={() => changeFont(1)} />}
          {!isBoard && <IconButton icon={Copy} label={t.copy} onClick={copy} />}
        </div>
      </header>
      {banner && <div className={styles.banner} data-tone={banner.tone} role="status">{banner.text}</div>}
      {items.length > 1 && (
        <div className={styles.tabsRow}>
          <ExampleTabs items={items} activeId={item.id} onSelect={select} teacherId={status === 'ended' ? null : teacherId} />
        </div>
      )}
      <div className={sideStyles.split}>
      {side && sideOpen && <QuestionSide side={side} />}
      <div className={sideStyles.main}>
      {isBoard ? (
        <StudentBoard item={item} board={live.state.boards?.[item.id]} loadBoard={live.loadBoard} classId={lesson.class_id} ended={status === 'ended'} />
      ) : (
      <>
      {writing && <WriterBar mine onGiveBack={giveBack} />}
      <div className={styles.work} ref={size.box}>
        <div className={styles.editorBox}>
          <CodeEditor value={code} onChange={onWrite} language={item.language} readOnly={!writing} label={item.title || t.name} fill fontSize={fontSize}
            highlights={item.highlight} issues={issues} onView={attach} completion={writing} />
          {!following && !writing && status !== 'ended' && (
            <button type="button" className={styles.followBtn} onClick={backToTeacher}>
              <Crosshair size={16} aria-hidden="true" />{t.backToTeacher}
            </button>
          )}
        </div>
        <Splitter size={size} />
        <div className={styles.termWrap} style={size.style} data-drag={size.dragging || undefined}>
          <LiveTerminal lines={localRun ? runner.lines : snapshotLines(run)}
            state={localRun ? (runner.phase === 'starting' ? 'starting' : runner.waiting ? 'waiting' : 'running') : termState}
            status={localRun ? null : run?.status} exception={localRun ? null : run?.exc} ms={run?.ms}
            cut={run?.cut} stale={stale} fontSize={Math.max(12, fontSize - 1)} collapsed={size.mode === 'min'}
            canInput={localRun} onSend={runner.send}
            lead={writing && item.language === 'java' ? (myRunning
              ? <IconButton icon={Square} variant="secondary" label={t.stop} onClick={runner.stop} className={styles.runBtn} />
              : <IconButton icon={Play} variant="primary" label={t.run} onClick={onRun} className={styles.runBtn} data-testid="live-student-run" />) : undefined}>
            <TermSizeButtons size={size} />
          </LiveTerminal>
        </div>
      </div>
      </>
      )}
      </div>
      </div>
    </div>
  );
}
