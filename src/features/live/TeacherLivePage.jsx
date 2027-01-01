import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowUpDown, Cloud, CloudOff, Copy, CopyPlus, Expand, FileCode2, FilePlus2, Highlighter, ListRestart, Pause, Pencil,
  Play, Plus, Presentation, Radio, RotateCcw, Shrink, Square, Trash2, X, ZoomIn, ZoomOut, Eraser, Flag, BookMarked, ArrowRight,
  PenLine, BookOpen, Eye, EyeOff,
} from 'lucide-react';
import IconButton from '../../components/ui/IconButton';
import ActionMenu from '../../components/ui/ActionMenu';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import CodeEditor from '../../components/code/CodeEditor';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { showToast } from '../../components/ui/Toast';
import { useJavaRun } from '../coderun/useJavaRun';
import {
  addLiveItem, controlLive, createLive, deleteLive, handLive, deleteLiveItem, duplicateLiveItem, fetchQuestionStarter, pushLiveCode, pushLiveRun, reorderLiveItems,
  setLiveActive, setLiveBase, setLiveSide, setLiveStatus, setLiveTitle, updateLiveItem,
} from './liveApi';
import TeacherBoard from './board/TeacherBoard';
import QuestionPicker from './board/QuestionPicker';
import QuestionSide from './board/QuestionSide';
import sideStyles from './board/side.module.css';
import { TEMPLATES, compileErrorLines, createSender, diffOne, runSnapshot, snapshotLines, spacingFor, teacherMessageMode } from './liveSync';
import { ControlButton, WriterBar } from './LiveControl';
import { useLiveLesson } from './useLiveLesson';
import LiveTerminal from './LiveTerminal';
import { fetchClassInfo } from '../classes/classesApi';
import { ArrangeExamples, ExampleTabs, LangChip, Splitter, StatusPill, TermSizeButtons, useFontSize, useTerminalSize } from './workspaceParts';
import { live as t, liveBoard as tb, liveControl as tc } from '../../i18n/he';
import styles from './live.module.css';

// The teacher's live lesson (M28): write, edit and run code in front of the class; every student of the class who
// opened the lesson sees the code, the highlighted lines and the terminal as they change.
// Typing is sent in batches (about twice a second, one request at a time, the latest code wins), so the database
// keeps the latest state and the class gets it at once. The code runs ONCE, here, with the app's Java runner, and the
// terminal is sent to the class. Nothing is broadcast while the lesson is paused or still a draft.
export default function TeacherLivePage() {
  const { lessonId } = useParams();
  const live = useLiveLesson(lessonId, { applyMessages: teacherMessageMode });
  const s = live.state;
  if (!s) return live.error ? <ErrorState message={t.notFound} onRetry={live.reload} /> : <LoadingState fullPage />;
  if (!s.ok || !s.can_manage) return <ErrorState message={t.notFound} />;
  return <Workspace key={lessonId} live={live} />;
}

const PENDING_KEY = (id) => `live.pending.${id}`;
const readPending = (id) => { try { return JSON.parse(localStorage.getItem(PENDING_KEY(id))) ?? {}; } catch { return {}; } };
// which example each question opened (so the book goes back to it instead of adding the same starter code twice)
const QEX_KEY = (id) => `live.qex.${id}`;
const readQuestionExamples = (id) => { try { return JSON.parse(localStorage.getItem(QEX_KEY(id))) ?? {}; } catch { return {}; } };
const writeQuestionExamples = (id, v) => { try { localStorage.setItem(QEX_KEY(id), JSON.stringify(v)); } catch { /* private mode */ } };
const writePending = (id, v) => { try { if (Object.keys(v).length) localStorage.setItem(PENDING_KEY(id), JSON.stringify(v)); else localStorage.removeItem(PENDING_KEY(id)); } catch { /* private mode */ } };

function Workspace({ live }) {
  const navigate = useNavigate();
  const { lesson, items } = live.state;
  const lessonId = lesson.id;
  const status = lesson.status;
  const ended = status === 'ended';
  const [activeId, setActiveId] = useState(lesson.active_item_id ?? items[0]?.id);
  const active = items.find((x) => x.id === activeId) ?? items[0];
  const [, bump] = useState(0);
  const codes = useRef(new Map());       // itemId -> the code as typed here (newer than the server's copy)
  const lines = useRef(new Map());       // itemId -> highlighted lines
  const atLine = useRef(new Map());      // itemId -> the line the cursor is on
  const revs = useRef(new Map());        // itemId -> rev the database gave the last push
  const [save, setSave] = useState('saved');
  const [project, setProject] = useState(false);
  const [full, setFull] = useState(false);
  const [fontSize, changeFont] = useFontSize(project ? 'teacher.project' : 'teacher', project ? 22 : 15);
  const size = useTerminalSize('teacher', { initial: 220 });
  const [renaming, setRenaming] = useState(null);
  const [arranging, setArranging] = useState(false);
  const [askEnd, setAskEnd] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [askDeleteLesson, setAskDeleteLesson] = useState(false);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState(lesson.title ?? '');
  const view = useRef(null);
  const shellRef = useRef(null);
  const boardFlush = useRef(null);         // the open board page's sender (M29)
  const [boardSave, setBoardSave] = useState('saved');
  const [sideOpen, setSideOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 760);
  const [pickSide, setPickSide] = useState(false);
  // a maths course (no programming language) gets boards only: no code examples, and "question" means the panel beside
  // the board (Yoav, 1.1). Until the course is known the full menu stays.
  const [codeCourse, setCodeCourse] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchClassInfo(lesson.class_id).then(({ data }) => { if (alive && data) setCodeCourse(Boolean(data.course?.programming_language)); });
    return () => { alive = false; };
  }, [lesson.class_id]);


  const codeOf = useCallback((it) => (it ? codes.current.get(it.id) ?? it.code ?? '' : ''), []);

  // ---------- a student writes the code (M32) ----------
  // While a student holds control, the active example is theirs: this screen shows what the database has (their edits
  // arrive as messages), sends nothing for it and does not run it. Whenever control changes hands, the database's copy
  // of the active example becomes this screen's starting point again.
  const control = lesson.control ?? null;
  const writerId = status === 'live' ? control?.u ?? null : null;
  const studentWrites = Boolean(writerId) && active?.kind !== 'board';
  const resetToServer = useCallback((it) => {
    if (!it) return;
    codes.current.delete(it.id);
    acked.current.set(it.id, { code: it.code ?? '', rev: it.rev ?? 0 });
    revs.current.set(it.id, it.rev ?? 0);
    setRuns((m) => { if (!m.has(it.id)) return m; const n = new Map(m); n.delete(it.id); return n; });
    const p = readPending(lessonId); if (it.id in p) { delete p[it.id]; writePending(lessonId, p); }
  }, [lessonId]);
  const lastWriter = useRef(writerId);
  useEffect(() => {
    if (lastWriter.current === writerId) return;
    lastWriter.current = writerId;
    resetToServer(live.state.items.find((x) => x.id === activeId));
    bump((n) => n + 1);
  }, [writerId]); // eslint-disable-line react-hooks/exhaustive-deps
  // a raised hand shows once as a short note with a button
  const knownHands = useRef(null);
  const [ctlBusy, setCtlBusy] = useState(false);
  async function giveControl(studentId) {
    setCtlBusy(true);
    await flushAll();
    if (running) await runner.stop();
    const res = await controlLive(lessonId, studentId);
    setCtlBusy(false);
    if (res.error || res.data?.ok === false) { showToast(t.save.error, { kind: 'error' }); return; }
    await live.reload();
  }
  async function takeBack() {
    setCtlBusy(true);
    const res = await controlLive(lessonId, null);
    setCtlBusy(false);
    if (res.error || res.data?.ok === false) { showToast(t.save.error, { kind: 'error' }); return; }
    await live.reload();
    showToast(tc.backToast);
  }
  async function lowerHand(studentId) {
    const res = await handLive(lessonId, false, studentId);
    if (res.error || res.data?.ok === false) { showToast(t.save.error, { kind: 'error' }); return; }
    await live.reload();
  }
  useEffect(() => {
    const now = (control?.hands ?? []).map((h) => h.u);
    const before = knownHands.current;
    knownHands.current = new Set(now);
    if (!before) return;
    for (const h of control?.hands ?? []) {
      if (!before.has(h.u)) showToast(tc.handToast(h.name || tc.student), { durationMs: 8000, action: { label: tc.give, onClick: () => giveControl(h.u) } });
    }
  }, [control?.hands]); // eslint-disable-line react-hooks/exhaustive-deps

  const hlOf = useCallback((it) => (it ? lines.current.get(it.id) ?? it.highlight ?? [] : []), []);

  // ---------- sending ----------
  // acked: what the database holds per example (code + rev), so a batch can go as one small edit against it
  const acked = useRef(new Map(items.map((it) => [it.id, { code: it.code ?? '', rev: it.rev ?? 0 }])));
  const limiter = useMemo(() => ({ next: 0, spacing: spacingFor(lesson.members) }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const sender = useMemo(() => createSender((itemId, v) => {
    const base = acked.current.get(itemId);
    const d = base ? diffOne(base.code, v.code) : null;
    const patch = d ? { b: base.rev, f: d.f, t: d.t, i: d.i } : null;
    return pushLiveCode(itemId, v.code, v.at, v.hl, patch).then((res) => {
      if (!res.error && res.data?.ok) { revs.current.set(itemId, res.data.rev); acked.current.set(itemId, { code: v.code, rev: res.data.rev }); }
      return res;
    });
  }, { interval: 400, limiter, onState: setSave }), [limiter]);
  const runSender = useMemo(() => createSender((itemId, run) => pushLiveRun(itemId, run), { interval: 300, limiter }), [limiter]);
  useEffect(() => { // examples added, copied or reloaded: the database's copy is the base for the next edit
    for (const it of items) if (!acked.current.has(it.id) && !codes.current.has(it.id)) acked.current.set(it.id, { code: it.code ?? '', rev: it.rev ?? 0 });
  }, [items]);
  useEffect(() => () => { sender.flush(); runSender.flush(); }, [sender, runSender]);
  const flushAll = useCallback(() => Promise.all([sender.flush(), boardFlush.current?.()]), [sender]);

  // unsent typing is kept on this device until the database has it (a dropped connection never loses work)
  useEffect(() => {
    const pending = readPending(lessonId);
    for (const it of items) {
      if (pending[it.id] != null && pending[it.id] !== it.code) {
        codes.current.set(it.id, pending[it.id]);
        sender.push(it.id, { code: pending[it.id], at: null, hl: it.highlight ?? [] });
      }
    }
    bump((n) => n + 1);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (save === 'saved' && !sender.busy) writePending(lessonId, {});
  }, [save, sender, lessonId]);

  const queue = useCallback((itemId) => {
    if (ended) return;
    if (studentWrites && itemId === active?.id) return; // the student's example: nothing is sent from here
    const it = items.find((x) => x.id === itemId);
    const code = codes.current.get(itemId) ?? it?.code ?? '';
    sender.push(itemId, { code, at: atLine.current.get(itemId) ?? null, hl: lines.current.get(itemId) ?? it?.highlight ?? [] });
    const p = readPending(lessonId); p[itemId] = code; writePending(lessonId, p);
  }, [ended, items, sender, lessonId, studentWrites, active]);

  const onChange = useCallback((value) => {
    if (!active || ended || studentWrites) return;
    codes.current.set(active.id, value);
    queue(active.id);
  }, [active, ended, queue, studentWrites]);

  // the cursor's line follows to the students (only when it moves to another line, and calmly)
  const lineTimer = useRef(null);
  const onUpdate = useCallback((u) => {
    if (!active || ended || !u.selectionSet || u.docChanged) return;
    const ln = u.state.doc.lineAt(u.state.selection.main.head).number;
    if (atLine.current.get(active.id) === ln) return;
    atLine.current.set(active.id, ln);
    clearTimeout(lineTimer.current);
    lineTimer.current = setTimeout(() => queue(active.id), 700);
  }, [active, ended, queue]);

  // ---------- running ----------
  const runCtx = useRef(null);            // { itemId, id, rev, code, startedAt }
  const [runs, setRuns] = useState(() => new Map());
  const pushRuns = status === 'live' || status === 'paused' || status === 'draft';
  const runner = useJavaRun({
    onChange: (snap) => {
      const c = runCtx.current;
      if (!c) return;
      const shot = runSnapshot(snap, c);
      setRuns((m) => new Map(m).set(c.itemId, { ...shot, code: c.code }));
      if (pushRuns) runSender.push(c.itemId, shot);
    },
  });
  const running = runner.phase === 'starting' || runner.phase === 'running';
  const onRun = useCallback(async () => {
    if (!active || active.kind === 'board' || active.language !== 'java' || running || studentWrites) return;
    const code = codeOf(active);
    await sender.flush();
    runCtx.current = { itemId: active.id, id: Math.random().toString(36).slice(2, 10), rev: revs.current.get(active.id) ?? active.rev ?? 0, code, startedAt: Date.now() };
    runner.run(code);
  }, [active, running, codeOf, sender, runner, studentWrites]);
  const onClearTerminal = () => {
    if (!active) return;
    runCtx.current = null;
    runner.clear();
    const shot = { id: 'clear', st: 'idle', lines: [], rev: 0 };
    setRuns((m) => new Map(m).set(active.id, shot));
    if (pushRuns) runSender.push(active.id, shot);
  };

  // ---------- examples ----------
  const select = useCallback(async (id) => {
    if (!id || id === active?.id) return;
    if (running) await runner.stop();
    clearTimeout(lineTimer.current);
    flushAll();
    if (writerId) resetToServer(items.find((x) => x.id === id)); // control follows the active example
    setActiveId(id);
    setRenaming(null);
    // every board / example keeps its own question (Yoav 1.1, M33): the database switches the panel with it
    if (!ended) { await setLiveActive(lessonId, id); live.reload(); }
  }, [active, running, runner, sender, ended, lessonId, writerId, resetToServer, items]); // eslint-disable-line react-hooks/exhaustive-deps

  const afterChange = async (res, { select: pick } = {}) => {
    if (res.error || res.data?.ok === false) {
      showToast(res.data?.reason === 'last_item' ? t.lastExample : t.save.error, { kind: 'error' });
      return false;
    }
    // a new or copied example becomes the active one: its own question (or none) goes beside it (M33)
    if (pick && !ended) await setLiveActive(lessonId, pick);
    await live.reload();
    if (pick) setActiveId(pick);
    return true;
  };
  async function addExample(kind, extra = {}) {
    setBusy(true);
    flushAll();
    const language = extra.language ?? active?.language ?? 'java';
    const code = kind === 'template' ? TEMPLATES[language] : kind === 'question' ? extra.code : '';
    const res = await addLiveItem(lessonId, { title: extra.title ?? '', language, code, kind: kind === 'board' ? 'board' : 'code' });
    setBusy(false);
    return (await afterChange(res, { select: res.data?.item_id })) ? res.data?.item_id ?? null : null;
  }
  async function duplicate() {
    if (!active) return;
    setBusy(true);
    await flushAll();
    const res = await duplicateLiveItem(active.id, `${exampleName(active)} (2)`.slice(0, 80));
    setBusy(false);
    await afterChange(res, { select: res.data?.item_id });
  }
  async function rename(value) {
    const id = renaming;
    setRenaming(null);
    if (value == null || !id) return;
    await afterChange(await updateLiveItem(id, { title: value }));
  }
  async function setLanguage(language) {
    if (!active || active.language === language) return;
    await afterChange(await updateLiveItem(active.id, { language }));
  }
  async function removeExample() {
    setAskDelete(false);
    if (!active) return;
    const res = await deleteLiveItem(active.id);
    if (await afterChange(res, { select: res.data?.active_item_id })) setActiveId(res.data?.active_item_id);
  }
  async function reorder(next) {
    await afterChange(await reorderLiveItems(lessonId, next.map((x) => x.id)));
  }
  // ---------- starting point / highlights / copy ----------
  function restore() {
    if (!active) return;
    const before = codeOf(active);
    const base = active.base_code ?? '';
    if (before === base) return;
    codes.current.set(active.id, base); bump((n) => n + 1); queue(active.id);
    const id = active.id;
    showToast(t.restored, { durationMs: 9000, action: { label: t.undo, onClick: () => { codes.current.set(id, before); bump((n) => n + 1); queue(id); } } });
  }
  async function setBase() {
    if (!active) return;
    const res = await setLiveBase(active.id, codeOf(active));
    if (await afterChange(res)) showToast(t.baseSet);
  }
  function toggleHighlight() {
    const v = view.current;
    if (!active || !v) return;
    const sel = v.state.selection.main;
    const a = v.state.doc.lineAt(sel.from).number;
    const b = v.state.doc.lineAt(sel.to).number;
    const cur = new Set(hlOf(active));
    const range = Array.from({ length: Math.min(b - a + 1, 200) }, (_, i) => a + i);
    const allOn = range.every((n) => cur.has(n));
    range.forEach((n) => (allOn ? cur.delete(n) : cur.add(n)));
    lines.current.set(active.id, [...cur].sort((x, y) => x - y).slice(0, 200));
    bump((n) => n + 1); queue(active.id);
  }
  function clearHighlight() {
    if (!active) return;
    lines.current.set(active.id, []); bump((n) => n + 1); queue(active.id);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(codeOf(active)); showToast(t.copied); } catch { /* no clipboard */ }
  }

  // ---------- lesson ----------
  async function changeStatus(next) {
    setBusy(true);
    await flushAll(); await runSender.flush();
    const res = await setLiveStatus(lessonId, next);
    setBusy(false);
    if (res.data?.reason === 'already_live') { showToast(t.alreadyLive, { kind: 'error' }); return; }
    if (await afterChange(res) && next === 'ended') showToast(t.ended);
  }
  async function saveTitle() {
    if ((title ?? '') === (lesson.title ?? '')) return;
    await afterChange(await setLiveTitle(lessonId, title));
  }
  async function newFromThis() {
    setBusy(true);
    const res = await createLive({ classId: lesson.class_id, title: lesson.title, language: active?.language ?? 'java', code: '', status: 'draft', from: lessonId });
    setBusy(false);
    if (res.data?.ok) navigate(`/teacher/live/${res.data.lesson_id}`, { replace: true });
    else showToast(t.save.error, { kind: 'error' });
  }
  async function removeLesson() {
    setAskDeleteLesson(false);
    setBusy(true);
    const res = await deleteLive(lessonId);
    setBusy(false);
    if (res.error || !res.data?.ok) { showToast(t.save.error, { kind: 'error' }); return; }
    try { localStorage.removeItem(PENDING_KEY(lessonId)); } catch { /* storage off */ }
    showToast(t.deletedToast);
    navigate(`/teacher/classes/${lesson.class_id}/live`, { replace: true });
  }
  // leaving goes straight back to the class page (a private student's page is that class's page too), not to the
  // live lesson's start screen (Yoav, 1.1); full screen ends with it
  const leave = async () => {
    await flushAll();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    navigate(`/teacher/classes/${lesson.class_id}`, { replace: true });
  };

  // full screen + keys + leaving with unsent typing
  useEffect(() => {
    const onFs = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); onRun(); }
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); sender.flush(); }
    };
    const onHide = () => { if (document.visibilityState === 'hidden') { sender.flush(); runSender.flush(); } };
    const onUnload = (e) => { if (sender.busy) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onUnload);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('beforeunload', onUnload); };
  }, [onRun, sender, runSender]);

  // ---------- what the terminal shows ----------
  const run = active ? runs.get(active.id) ?? active.run ?? null : null;
  const isLiveRun = runCtx.current?.itemId === active?.id && running;
  const termState = isLiveRun ? (runner.phase === 'starting' ? 'starting' : runner.waiting ? 'waiting' : 'running') : run && run.st !== 'idle' ? 'done' : 'idle';
  const termLines = isLiveRun ? runner.lines : snapshotLines(run);
  const code = codeOf(active);
  const stale = !isLiveRun && run?.st === 'done' && run.code != null && run.code !== code;
  const issues = useMemo(() => {
    if (!run || run.status !== 'COMPILE_ERROR' || run.w || stale) return null;
    const text = [...snapshotLines(run).map((l) => l.text), run.exc ?? ''].join('');
    const found = compileErrorLines(text);
    return found.length ? found.map((x) => ({ line: x.line, ch: '!', text: x.text })) : null;
  }, [run, stale]);

  // the question beside the board / the code (M29). One book picks it (Yoav, 1.1): it opens in the panel at once, and in a
  // programming course, on a code example, a code question also opens its starter code as a new example (once per
  // question: picking it again goes back to that example). The eye opens and closes the panel on this screen.
  const sideQ = live.state.lesson.side?.q ?? null;
  const lastSideQ = useRef(sideQ);
  useEffect(() => { if (sideQ && sideQ !== lastSideQ.current) setSideOpen(true); lastSideQ.current = sideQ; }, [sideQ]);
  async function pickQuestion(id, preview) {
    setPickSide(false);
    const starter = codeCourse !== false && active?.kind !== 'board' && preview?.type === 'code';
    const made = starter ? readQuestionExamples(lessonId)[id] : null;
    if (made && items.some((x) => x.id === made)) { await select(made); setSideOpen(true); return; } // it keeps its question
    if (starter) { // the starter code opens as a new example first, and the question goes beside that example
      const { data, error } = await fetchQuestionStarter(id, active?.language ?? 'java');
      if (error || !data) { showToast(t.save.error, { kind: 'error' }); return; }
      const language = data.language === 'csharp' ? 'csharp' : 'java';
      const itemId = await addExample('question', { code: data.code?.trim() ? data.code : TEMPLATES[language], title: data.title?.slice(0, 80) ?? '', language });
      if (!itemId) return;
      writeQuestionExamples(lessonId, { ...readQuestionExamples(lessonId), [id]: itemId });
    }
    const res = await setLiveSide(lessonId, id);
    if (res.error || res.data?.ok === false) { showToast(t.save.error, { kind: 'error' }); return; }
    setSideOpen(true);
    await live.reload();
  }


  if (!active) return <ErrorState message={t.notFound} />;
  const isBoard = active.kind === 'board';
  const saveState = isBoard ? boardSave : save;
  const SaveIcon = saveState === 'error' ? CloudOff : Cloud;
  const side = live.state.lesson.side ?? null;
  const exampleName = (it) => it.title || (it.kind === 'board' ? tb.boardN(items.filter((x) => x.kind === 'board').indexOf(it) + 1) : t.exampleN(items.indexOf(it) + 1));
  const shown = live.state.lesson;
  const examplesMenu = [
    { label: t.rename, icon: Pencil, onSelect: () => setRenaming(active.id) },
    { label: t.duplicate, icon: CopyPlus, onSelect: duplicate },
    ...(isBoard ? [] : [
      { label: 'Java', icon: FileCode2, checked: active.language === 'java', onSelect: () => setLanguage('java') },
      { label: 'C#', icon: FileCode2, checked: active.language === 'csharp', onSelect: () => setLanguage('csharp') },
    ]),
    ...(items.length > 1 ? [{ label: t.arrange, icon: ArrowUpDown, onSelect: () => setArranging(true) }] : []),
    ...(items.length > 1 ? [{ label: t.deleteExample, icon: Trash2, danger: true, onSelect: () => setAskDelete(true) }] : []),
  ];
  const addMenu = [
    { label: t.from.template, icon: FileCode2, onSelect: () => addExample('template') },
    { label: t.from.empty, icon: FilePlus2, onSelect: () => addExample('empty') },
    { label: tb.addBoard, icon: PenLine, onSelect: () => addExample('board') },
  ];
  const eye = side && (
    <IconButton icon={sideOpen ? Eye : EyeOff} label={sideOpen ? tb.sideHide : tb.sideReveal} aria-pressed={sideOpen}
      onClick={() => setSideOpen((o) => !o)} data-testid="live-side-eye" />
  );

  return (
    <div className={styles.shell} ref={shellRef} data-project={project || undefined} dir="rtl">
      <header className={styles.bar}>
        <IconButton icon={ArrowRight} label={t.close} onClick={leave} />
        <div className={styles.titleBox}>
          <input className={`${styles.title} ${ended ? styles.titleStatic : ''}`} value={title} placeholder={t.untitled} maxLength={120}
            readOnly={ended} aria-label={t.titlePh} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          {!project && <span className={styles.sub}>{shown.class_title}</span>}
        </div>
        <StatusPill status={status} conn={live.conn} />
        {!ended && <span className={`${styles.saveIcon} ${styles.hideNarrow}`} data-state={saveState} title={t.save[saveState]} aria-label={t.save[saveState]} role="status"><SaveIcon size={18} aria-hidden="true" /></span>}
        <span className={styles.spacer} />
        <div className={styles.barGroup}>
          {status === 'draft' && <IconButton icon={Radio} variant="primary" label={t.goLive} loading={busy} onClick={() => changeStatus('live')} />}
          {status === 'live' && <IconButton icon={Pause} label={t.pause} disabled={busy} onClick={() => changeStatus('paused')} />}
          {status === 'paused' && <IconButton icon={Radio} variant="primary" label={t.resume} loading={busy} onClick={() => changeStatus('live')} />}
          {ended && <IconButton icon={ListRestart} variant="primary" label={t.newFromThis} loading={busy} onClick={newFromThis} />}
          {(ended || status === 'draft') && <IconButton icon={Trash2} label={status === 'draft' ? t.deleteDraft : t.deleteLesson} disabled={busy} onClick={() => setAskDeleteLesson(true)} />}
          {!isBoard && <span className={styles.hideTiny}><IconButton icon={ZoomOut} label={t.fontDown} onClick={() => changeFont(-1)} /></span>}
          {!isBoard && <span className={styles.hideTiny}><IconButton icon={ZoomIn} label={t.fontUp} onClick={() => changeFont(1)} /></span>}
          {!isBoard && <IconButton icon={Presentation} label={project ? t.projectOff : t.project} aria-pressed={project} onClick={() => setProject((p) => !p)} />}
          <span className={styles.hideNarrow}><IconButton icon={full ? Shrink : Expand} label={full ? t.fullscreenOff : t.fullscreen} onClick={toggleFull} /></span>
          {!ended && <IconButton icon={Flag} label={t.end} className={styles.endBtn} disabled={busy} onClick={() => setAskEnd(true)} />}
        </div>
      </header>

      <div className={styles.tabsRow}>
        <ExampleTabs items={items} activeId={active.id} onSelect={select} renaming={renaming} onRename={rename} />
        <div className={styles.tools}>
          {!ended && (codeCourse === false
            ? <IconButton icon={Plus} label={tb.addBoard} onClick={() => addExample('board')} disabled={busy} />
            : <ActionMenu label={t.addExample} icon={Plus} items={addMenu} />)}
          {!ended && <IconButton icon={BookOpen} label={tb.pickQuestion} onClick={() => setPickSide(true)} data-testid="live-pick-question" />}
          {eye}
          {status === 'live' && control && (!isBoard || writerId) && (
            <ControlButton control={control} busy={ctlBusy} onGive={giveControl} onTakeBack={takeBack} onLower={lowerHand} />
          )}
          {!ended && <ActionMenu label={t.languageOf} items={examplesMenu} />}
        </div>
      </div>

      <div className={sideStyles.split}>
      {side && sideOpen && (
        <QuestionSide side={side} />
      )}
      <div className={sideStyles.main}>
      {isBoard ? (
        <>
          {arranging && <ArrangeExamples items={items} onMove={reorder} onClose={() => setArranging(false)} />}
          <TeacherBoard key={active.id} item={active} lessonId={lessonId} classId={lesson.class_id} ended={ended} limiter={limiter} members={lesson.members}
            onSave={setBoardSave} flushRef={boardFlush} />
        </>
      ) : (
      <>
      {studentWrites && <WriterBar name={control.name} onTakeBack={takeBack} />}
      <div className={styles.work} ref={size.box}>
        {arranging && <ArrangeExamples items={items} onMove={reorder} onClose={() => setArranging(false)} />}
        <div className={styles.editorBox}>
          <CodeEditor value={code} onChange={onChange} language={active.language} readOnly={ended || studentWrites} label={active.title || t.exampleN(items.indexOf(active) + 1)}
            fill fontSize={fontSize} highlights={hlOf(active)} completion={!ended} issues={issues}
            onView={(v) => { view.current = v; }} onUpdate={onUpdate} />
        </div>
        <Splitter size={size} />
        <div className={styles.termWrap} style={size.style} data-drag={size.dragging || undefined}>
          <LiveTerminal lines={termLines} state={termState} status={isLiveRun ? null : run?.status} exception={isLiveRun ? null : run?.exc}
            ms={run?.ms} cut={run?.cut} stale={stale} canInput={isLiveRun} onSend={runner.send}
            fontSize={Math.max(12, fontSize - 1)} collapsed={size.mode === 'min'} lead={active.language === 'java'
              ? (running && runCtx.current?.itemId === active.id
                ? <IconButton icon={Square} variant="secondary" label={t.stop} onClick={runner.stop} className={styles.runBtn} />
                : <IconButton icon={Play} variant="primary" label={t.run} onClick={onRun} disabled={running || studentWrites} className={styles.runBtn} data-testid="live-run" />)
              : <span className={styles.note} title={t.csharpNoRun}><LangChip language="csharp" /> {t.csharpNoRun}</span>}>
            {!ended && !studentWrites && <span className={styles.hideTiny}><IconButton icon={Highlighter} label={t.highlight} onClick={toggleHighlight} /></span>}
            {!ended && !studentWrites && hlOf(active).length > 0 && <IconButton icon={Eraser} label={t.clearHighlight} onClick={clearHighlight} />}
            {!ended && !studentWrites && active.base_code != null && <IconButton icon={RotateCcw} label={t.restore} disabled={code === (active.base_code ?? '')} onClick={restore} />}
            {!ended && <span className={styles.hideNarrow}><IconButton icon={BookMarked} label={t.setBase} disabled={code === (active.base_code ?? '')} onClick={setBase} /></span>}
            <span className={styles.hideNarrow}><IconButton icon={Copy} label={t.copy} onClick={copy} /></span>
            {(termLines.length > 0 || run) && !running && !studentWrites && <IconButton icon={X} label={t.clear} onClick={onClearTerminal} />}
            <TermSizeButtons size={size} />
          </LiveTerminal>
        </div>
      </div>
      </>
      )}
      </div>
      </div>

      <ConfirmDialog open={askDeleteLesson} danger title={status === 'draft' ? t.deleteDraftTitle : t.deleteLessonTitle}
        body={status === 'draft' ? t.deleteDraftBody : t.deleteLessonBody} confirmLabel={status === 'draft' ? t.deleteDraft : t.deleteLesson}
        busy={busy} onCancel={() => setAskDeleteLesson(false)} onConfirm={removeLesson} />
      <ConfirmDialog open={askEnd} title={t.endTitle} body={t.endBody} confirmLabel={t.endConfirm} busy={busy}
        onCancel={() => setAskEnd(false)} onConfirm={() => { setAskEnd(false); changeStatus('ended'); }} />
      <ConfirmDialog open={askDelete} danger title={t.deleteExampleTitle(exampleName(active))}
        body={t.deleteExampleBody} confirmLabel={t.deleteExample} onCancel={() => setAskDelete(false)} onConfirm={removeExample} />
      <QuestionPicker open={pickSide} classId={lesson.class_id} courseId={shown.course_id} current={side?.q ?? null} isBoard={isBoard}
        starterLabel={codeCourse !== false && !isBoard ? tb.toSideStarter : null}
        onPick={pickQuestion} onClose={() => setPickSide(false)} />
    </div>
  );
}
