import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ban, Clock, Flag, Lock, LockOpen, Pin, PinOff, SendHorizontal, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import ActionMenu from '../../components/ui/ActionMenu';
import Button from '../../components/ui/Button';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { hueFor } from '../../components/ui/HueAvatar';
import IconButton from '../../components/ui/IconButton';
import Select from '../../components/ui/Select';
import { ErrorState } from '../../components/ui/States';
import { showToast } from '../../components/ui/Toast';
import Markdown from '../../components/markdown/Markdown';
import { chat as t, common, formatRelativeDay, formatTime } from '../../i18n/he';
import * as api from './chatApi';
import { announceChatRead } from './useChatUnread';
import { MAX_BODY, bubbleHue, canSend, mergeMessages, messageRows, sinceFor } from './chatModel';
import { getConv, setConv } from './chatCache';
import ChatHeader, { useChatChrome } from './ChatHeader';
import { GroupMuteBell } from './PushControls';
import { useLiveRefresh, useLiveStatus } from '../../lib/live';
import { notifyChatMessage } from '../../lib/push';
import styles from './chat.module.css';

// One open conversation. A live ping for this conversation (M20) makes it ask at once for what changed (new, deleted,
// pinned or reported messages) and merge it in; while live it also asks every 30 seconds as a safety net, and every
// few seconds when live updates are off. Opening it, and new messages arriving while it is on
// screen, mark it read.
const POLL_MS = 3000;
const POLL_LIVE_MS = 30_000;
const RETENTION_CHOICES = [3, 6, 12, 18, 24, 36];
// the pinned bar is one line of plain text: the marks of bold, italics and code are left out
const plain = (md) => String(md ?? '').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
const coarse = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

// Inside the chat page (ChatChrome) the conversation's name and menu go into the chat's one header; on its own (tests)
// it draws its own. While it loads it shows quiet placeholder bubbles, or the last copy it had in this tab (cacheKey).
export default function Conversation({ threadId, role, base, onActivity, cacheKey = null }) {
  const chrome = useChatChrome();
  const [cached] = useState(() => getConv(cacheKey));
  const [info, setInfo] = useState(cached?.info ?? null);
  const [feed, setFeed] = useState(cached?.feed ?? null); // { messages, pinned, canWrite, muted, blocked, hasMore, now }
  // messages already on screen when the conversation opened; the ones that arrive later rise in
  const known = useRef(cached ? new Set(cached.feed.messages.map((m) => m.id)) : null);
  const [failed, setFailed] = useState(null); // null | 'gone' | 'error'
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [showRetention, setShowRetention] = useState(false);
  const [olderBusy, setOlderBusy] = useState(false);
  const scroller = useRef(null);
  const nearBottom = useRef(true);
  const anchor = useRef(null); // { height, top } while an older page is merged in, to keep the view still
  const feedRef = useRef(null); feedRef.current = feed;
  const polling = useRef(false);
  // The keyboard stays open after Send, as in WhatsApp: the send button never takes the focus from the writing box, and
  // when the box had it as the button was pressed it gets it back at once (within the tap, so a phone keeps its keyboard).
  const input = useRef(null);
  const typing = useRef(false);

  const markSeen = useCallback(() => {
    api.markRead(threadId).then(() => { announceChatRead(); onActivity?.(); }, () => {});
  }, [threadId, onActivity]);

  // A first failed load is tried once more after a moment (a passing network hiccup, or the page still signing in)
  // before the error with its retry button is shown.
  const load = useCallback(async (again = true) => {
    setFailed(null);
    const fail = (kind) => {
      if (kind === 'error' && again) { setTimeout(() => load(false), 800); return; }
      setFailed(kind);
    };
    try {
      const [i, f] = await Promise.all([api.fetchThreadInfo(threadId), api.fetchFeed(threadId)]);
      if (i.error || f.error) { fail(i.error?.code === 'P0002' || f.error?.code === 'P0002' ? 'gone' : 'error'); return; }
      setInfo(i.data);
      if (!known.current || !feedRef.current) known.current = new Set((f.data.messages ?? []).map((m) => m.id));
      setFeed({ messages: f.data.messages ?? [], pinned: f.data.pinned ?? [], canWrite: f.data.can_write, muted: f.data.muted,
        blocked: f.data.blocked, hasMore: f.data.has_more, now: f.data.now });
      nearBottom.current = true;
      markSeen();
    } catch { fail('error'); }
  }, [threadId, markSeen]);

  useEffect(() => { load(); }, [load]);

  const poll = useCallback(async () => {
    const cur = feedRef.current;
    if (!cur || polling.current) return;
    polling.current = true;
    try {
      const { data, error } = await api.fetchFeed(threadId, { since: sinceFor(cur.messages, cur.now) });
      if (error || !data?.ok) { if (error?.code === 'P0002') setFailed('gone'); return; }
      const incoming = data.messages ?? [];
      const known = new Set(cur.messages.map((m) => m.id));
      const fresh = incoming.some((m) => !known.has(m.id) && !m.mine);
      setFeed((f) => (f ? { ...f, messages: mergeMessages(f.messages, incoming), pinned: data.pinned ?? [], canWrite: data.can_write,
        muted: data.muted, blocked: data.blocked, now: data.now } : f));
      if (fresh && document.visibilityState === 'visible') markSeen();
    } catch { /* the next tick tries again */ } finally { polling.current = false; }
  }, [threadId, markSeen]);

  const live = useLiveStatus() === 'live';
  useLiveRefresh(['chat'], poll, { filter: (e) => e.t === threadId, delay: 50 });
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') poll(); };
    const timer = setInterval(tick, live ? POLL_LIVE_MS : POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [poll, live]);

  // the teacher's screen also clears messages whose keeping time is over (reads hide them anyway); once per tab and day
  useEffect(() => {
    if (role !== 'teacher') return;
    const key = 'hevanti.chat.purged'; const today = new Date().toDateString();
    try { if (sessionStorage.getItem(key) === today) return; sessionStorage.setItem(key, today); } catch { /* ignore */ }
    // the client returns a thenable with no .catch, so both handlers go through then
    Promise.resolve().then(() => api.purgeExpired()).then(() => {}, () => {});
  }, [role]);

  // keep the newest message in view when the user is at the bottom; keep the view still when older ones load above
  useLayoutEffect(() => {
    const el = scroller.current; if (!el || !feed) return;
    if (anchor.current) { el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height); anchor.current = null; return; }
    if (nearBottom.current) el.scrollTop = el.scrollHeight;
  }, [feed?.messages]); // eslint-disable-line react-hooks/exhaustive-deps

  // When the box gets shorter (the phone's keyboard opens) the newest message stays in view, as in WhatsApp
  useEffect(() => {
    const el = scroller.current; if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { if (nearBottom.current) el.scrollTop = el.scrollHeight; });
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!feed]); // eslint-disable-line react-hooks/exhaustive-deps

  function onScroll() {
    const el = scroller.current; if (!el) return;
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  async function loadOlder() {
    const cur = feedRef.current; if (!cur?.messages.length) return;
    setOlderBusy(true);
    const { data, error } = await api.fetchFeed(threadId, { before: cur.messages[0].created_at });
    setOlderBusy(false);
    if (error || !data?.ok) { showToast(t.failed, { kind: 'error' }); return; }
    const el = scroller.current;
    anchor.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
    setFeed((f) => ({ ...f, messages: mergeMessages(f.messages, data.messages ?? []), hasMore: data.has_more }));
  }

  async function send() {
    if (!canSend(text) || sending) return;
    setSending(true); setSendError(null);
    try {
      const { data, error } = await api.sendMessage(threadId, text.trim());
      if (error || !data?.ok) {
        const reason = data?.reason;
        setSendError(reason === 'too_fast' ? t.tooFast : reason === 'muted' ? t.mutedNote : reason === 'blocked' ? t.blockedNote : t.sendFailed);
        if (reason === 'muted' || reason === 'blocked') poll();
        return;
      }
      notifyChatMessage(data.id); // phone notifications for the other side (M23); never waits, never fails the send
      setText('');
      nearBottom.current = true;
      await poll();
      onActivity?.();
    } catch { setSendError(t.sendFailed); } finally { setSending(false); }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !coarse()) { e.preventDefault(); send(); }
  }

  async function act(call, after) {
    try {
      const { data, error } = await call();
      if (error || (data && data.ok === false)) { showToast(t.failed, { kind: 'error' }); return; }
      after?.();
      await poll();
    } catch { showToast(t.failed, { kind: 'error' }); }
  }
  const reloadInfo = () => api.fetchThreadInfo(threadId).then(({ data }) => { if (data) setInfo(data); }, () => {});

  // the last copy, for the next time this conversation opens in this tab
  useEffect(() => { if (info && feed) setConv(cacheKey, { info, feed }); }, [cacheKey, info, feed]);

  const isClass = info?.kind === 'class';
  const subtitle = !info ? null : isClass ? [info.course_title, typeof info.members === 'number' ? t.members(info.members) : null].filter(Boolean).join(' · ') : t.personalChat;
  const head = info ? { mode: 'conv', kind: isClass ? 'class' : 'direct', seed: isClass ? info.class_id : info.person_id, title: info.title, sub: subtitle } : null;
  const setHead = chrome?.setHead;
  useEffect(() => {
    if (setHead && head) setHead({ ...head, threadId });
  }, [setHead, threadId, head?.kind, head?.seed, head?.title, head?.sub]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return failed === 'gone' ? <ErrorState message={t.notFound} /> : <ErrorState message={t.failed} onRetry={() => load(false)} />;
  if (!info || !feed) return <ConversationSkeleton />;

  const isTeacher = role === 'teacher';
  const blockedIds = new Set((info.blocked ?? []).map((b) => b.id));
  const chatMenu = [];
  if (isTeacher && isClass) {
    chatMenu.push(feed.muted
      ? { label: t.unmute, icon: LockOpen, onSelect: () => act(() => api.setMuted(threadId, false)) }
      : { label: t.mute, icon: Lock, onSelect: () => act(() => api.setMuted(threadId, true)) });
    for (const b of info.blocked ?? []) {
      chatMenu.push({ label: t.unblockWriter(b.name), icon: UserCheck, onSelect: () => act(() => api.setWriteBlock(threadId, b.id, false), reloadInfo) });
    }
  }
  if (isTeacher) chatMenu.push({ label: t.retention, icon: Clock, onSelect: () => setShowRetention((v) => !v) });

  function messageMenu(m) {
    if (m.deleted) return [];
    const items = [];
    if (isTeacher) {
      items.push(m.pinned ? { label: t.unpin, icon: PinOff, onSelect: () => act(() => api.setPinned(m.id, false)) }
        : { label: t.pin, icon: Pin, onSelect: () => act(() => api.setPinned(m.id, true)) });
      if (m.reports > 0) items.push({ label: t.keepMessage, icon: ShieldCheck, onSelect: () => act(() => api.dismissReports(m.id)) });
      if (isClass && !m.from_teacher && m.author_id) {
        items.push(blockedIds.has(m.author_id)
          ? { label: t.unblockWriter(m.author_name), icon: UserCheck, onSelect: () => act(() => api.setWriteBlock(threadId, m.author_id, false), reloadInfo) }
          : { label: t.blockWriter(m.author_name), icon: Ban, onSelect: () => act(() => api.setWriteBlock(threadId, m.author_id, true), reloadInfo) });
      }
      items.push({ label: t.delete, icon: Trash2, danger: true, onSelect: () => setToDelete(m) });
    } else {
      if (isClass && !m.mine && !m.reported) items.push({ label: t.report, icon: Flag, onSelect: () => act(() => api.reportMessage(m.id), () => showToast(t.reportDone)) });
      if (m.mine) items.push({ label: t.delete, icon: Trash2, danger: true, onSelect: () => setToDelete(m) });
    }
    return items;
  }

  const note = !feed.canWrite ? (feed.blocked ? t.blockedNote : t.mutedNote) : isTeacher && feed.muted ? t.mutedTeacherNote : null;
  const tooLong = text.trim().length > MAX_BODY;
  const actions = chatMenu.length > 0 ? <ActionMenu label={t.chatMenu} items={chatMenu} /> : null;
  // a class chat has a bell to mute its phone notifications (M26); a personal chat with the teacher cannot be muted
  const menu = isClass || actions ? <>{isClass && <GroupMuteBell key={threadId} threadId={threadId} />}{actions}</> : null;

  const convHue = hueFor(head.seed ?? head.title);
  return (
    <div className={`hued ${styles.conversation}`} style={{ '--h': convHue }}>
      {chrome ? (chrome.slot && menu && createPortal(menu, chrome.slot))
        : <ChatHeader head={head}>{menu}</ChatHeader>}

      {showRetention && <RetentionPanel current={info.retention_months} onClose={() => setShowRetention(false)} onSaved={reloadInfo} />}

      {feed.pinned.length > 0 && (
        <div className={styles.pinnedBar} role="region" aria-label={t.pinned}>
          <Pin size={16} aria-hidden="true" className={styles.pinIcon} />
          <ul className={styles.pinnedList}>
            {feed.pinned.slice(-3).map((m) => <li key={m.id} className={styles.pinnedItem}><strong>{m.author_name}:</strong> {plain(m.body)}</li>)}
          </ul>
        </div>
      )}

      <div className={styles.scroller} ref={scroller} onScroll={onScroll}>
        {feed.hasMore && (
          <div className={styles.olderRow}><Button variant="ghost" onClick={loadOlder} loading={olderBusy}>{t.earlier}</Button></div>
        )}
        {feed.messages.length === 0 && <p className={styles.noMessages}>{t.noMessagesYet}</p>}
        <ol className={styles.messages} aria-live="polite" aria-relevant="additions">
          {messageRows(feed.messages).map((r) => (r.type === 'day'
            ? <li key={r.key} className={styles.day}><span>{formatRelativeDay(r.at)}</span></li>
            : <Message key={r.key} m={r.message} first={r.first} convHue={convHue} isClass={isClass} isTeacher={isTeacher} menu={messageMenu(r.message)}
              fresh={Boolean(known.current) && !known.current.has(r.message.id)} />))}
        </ol>
      </div>

      {note && <p className={styles.writeNote} role="status">{note}</p>}
      {feed.canWrite && (
        <form className={styles.composer} onSubmit={(e) => {
          e.preventDefault();
          if (typing.current && document.activeElement !== input.current) input.current?.focus({ preventScroll: true });
          typing.current = false;
          send();
        }}>
          <textarea className={styles.input} value={text} rows={1} dir="auto" aria-label={t.write} placeholder={t.write}
            onChange={(e) => { setText(e.target.value); setSendError(null); }} onKeyDown={onKeyDown}
            ref={(el) => { input.current = el; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; el.style.overflowY = el.scrollHeight > 160 ? 'auto' : 'hidden'; } }} />
          <IconButton type="submit" icon={SendHorizontal} label={t.send} variant="primary" disabled={!canSend(text)} loading={sending}
            onPointerDown={() => { typing.current = document.activeElement === input.current; }}
            onMouseDown={(e) => e.preventDefault()} />
        </form>
      )}
      {(sendError || tooLong) && <p className={styles.sendError} role="alert">{tooLong ? t.tooLong(MAX_BODY) : sendError}</p>}

      <ConfirmDialog open={Boolean(toDelete)} title={t.deleteConfirmTitle} body={t.deleteConfirmBody} confirmLabel={t.delete} danger
        onCancel={() => setToDelete(null)}
        onConfirm={() => { const m = toDelete; setToDelete(null); act(() => api.deleteMessage(m.id)); }} />
    </div>
  );
}

// The other side's bubbles carry the writer's own pastel colour (the teacher's are mint, mine lavender).
function Message({ m, first, convHue, isClass, isTeacher, menu, fresh }) {
  const showName = first && !m.mine && isClass;
  // every bubble in a neighbouring shade of the conversation's colour (bubbleHue); a deleted one stays an empty outline
  const kind = m.mine ? styles.mineBubble : m.from_teacher ? styles.fromTeacher : styles.tinted;
  return (
    <li className={`${styles.msgRow} ${m.mine ? styles.mine : ''} ${first ? styles.first : ''} ${fresh ? 'motion-item-in' : ''}`}>
      <div className={`hued ${styles.bubble} ${m.deleted ? styles.deletedBubble : kind}`} style={{ '--h': bubbleHue(convHue, m) }}>
        {showName && (
          <span className={styles.author}>{m.author_name}{m.from_teacher && <span className={styles.teacherTag}>{t.teacherTag}</span>}</span>
        )}
        {m.deleted ? <span className={styles.deletedText}>{t.deleted}</span> : <div className={styles.body}><Markdown breaks>{m.body}</Markdown></div>}
        <span className={styles.meta}>
          {m.pinned && <Pin size={12} aria-label={t.pinnedOne} />}
          {isTeacher && m.reports > 0 && <span className={styles.reportTag}><Flag size={12} aria-hidden="true" />{t.reports(m.reports)}</span>}
          {!isTeacher && m.reported && <span className={styles.reportTag}><Flag size={12} aria-hidden="true" />{t.reported}</span>}
          <time dateTime={m.created_at}>{formatTime(m.created_at)}</time>
        </span>
      </div>
      {menu.length > 0 && <div className={styles.msgMenu}><ActionMenu label={t.messageActions} items={menu} /></div>}
    </li>
  );
}

function RetentionPanel({ current, onClose, onSaved }) {
  const [months, setMonths] = useState(String(current ?? 12));
  const [busy, setBusy] = useState(false);
  const choices = RETENTION_CHOICES.includes(Number(current)) ? RETENTION_CHOICES : [...RETENTION_CHOICES, Number(current)].sort((a, b) => a - b);
  async function save() {
    setBusy(true);
    const { data, error } = await api.setRetention(Number(months));
    setBusy(false);
    if (error || !data?.ok) { showToast(t.failed, { kind: 'error' }); return; }
    showToast(t.retentionSaved);
    onSaved?.(); onClose();
  }
  return (
    <div className={styles.retention}>
      <p className={styles.retentionText}><strong>{t.retentionTitle}.</strong> {t.retentionBody}</p>
      <div className={styles.retentionRow}>
        <Select compact aria-label={t.retentionMonths} value={months} onChange={(e) => setMonths(e.target.value)}
          options={choices.map((n) => ({ value: String(n), label: `${n} ${t.retentionMonths}` }))} />
        <Button onClick={save} loading={busy}>{t.retentionSave}</Button>
        <Button variant="ghost" onClick={onClose}>{common.cancel}</Button>
      </div>
    </div>
  );
}

// While a conversation loads: placeholder bubbles on both sides, where the messages will be, so the chat never turns
// into an empty page with a spinner. The header above already shows whom the conversation is with.
export function ConversationSkeleton() {
  const widths = [62, 44, 70, 38, 55];
  return (
    <div className={styles.conversation}>
      <div className={`${styles.scroller} ${styles.skelScroller}`} role="status" aria-label={common.loading}>
        {widths.map((w, i) => (
          <div key={w} className={`${styles.skelBubble} ${i % 2 ? styles.skelMine : ''}`} style={{ width: `${w}%`, animationDelay: `${i * 80}ms` }} />
        ))}
      </div>
    </div>
  );
}
