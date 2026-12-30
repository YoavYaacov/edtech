import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { MessagesSquare } from 'lucide-react';
import { ErrorState, EmptyState } from '../../components/ui/States';
import { useAuth } from '../auth/AuthProvider';
import { chat as t } from '../../i18n/he';
import { useActiveCourse } from '../student/ActiveCourse';
import { fetchMyChats, openChat } from './chatApi';
import { inCourse } from './chatModel';
import { useCourseClasses } from './useCourseClasses';
import { useFitVisibleScreen } from './useFitVisibleScreen';
import { getList, setList } from './chatCache';
import ChatHeader, { ChatChrome } from './ChatHeader';
import ChatList from './ChatList';
import Conversation, { ConversationSkeleton } from './Conversation';
import { useLiveRefresh, useLiveStatus } from '../../lib/live';
import { backToList, leaveChat, normalizeChat, useChatHistoryShape } from './chatNav';
import styles from './chat.module.css';

// /teacher/chat[/:threadId] and /student/chat[/:threadId]. ?class=<id> or ?person=<id> finds or starts that conversation
// (links from the class page and the private student's page) and replaces the address with the conversation's own.
// Desktop: the list and the open conversation side by side. Phone: the list, or the conversation with a way back.
// with live updates (M20) the list is read again on every chat ping; the timer is only a slow safety net
const LIST_EVERY_MS = 15_000;
const LIST_EVERY_LIVE_MS = 60_000;
const FROM_KEY = 'hevanti.chatFrom';
const PHONE = '(max-width: 800px)';

export default function ChatPage() {
  const { profile } = useAuth();
  const role = profile.role === 'teacher' ? 'teacher' : 'student';
  const base = `/${role}/chat`;
  const { threadId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // the list the chat showed last in this tab draws at once; a fresh one replaces it moments later
  const listKey = profile.id ? `${profile.id}:${role}` : null;
  const [chats, setChats] = useState(() => getList(listKey)); // null = first load
  const [listError, setListError] = useState(false);
  const [opening, setOpening] = useState(null); // null | 'busy' | 'failed'
  const busy = useRef(false);
  // A student sees only the current course's class chats (and the personal chat with the teacher, in every course).
  const { active } = useActiveCourse();
  const classIds = useCourseClasses(role === 'student' ? active?.id : null);
  const shown = chats && classIds !== undefined ? inCourse(chats, classIds) : null;

  // On a phone the chat opens over the screen it was called from, like a pop-up that fills the screen. Back (the arrow,
  // Android's Back, the browser's) goes from a conversation to the list and from the list out to that screen, as in
  // WhatsApp; the red X leaves the chat at once. The history is kept in that shape by chatNav.js. The screen the chat
  // was opened from is also kept for the session, for the X when the history cannot be used (a tab opened on the chat).
  const location = useLocation();
  useEffect(() => {
    const from = location.state?.chatFrom;
    if (from && !from.startsWith(base)) { try { sessionStorage.setItem(FROM_KEY, from); } catch { /* ignore */ } }
  }, [location.state, base]);
  const close = useCallback(() => {
    let from = null; try { from = sessionStorage.getItem(FROM_KEY); } catch { /* ignore */ }
    leaveChat(navigate, location, from && from.startsWith(`/${role}`) && !from.startsWith(base) ? from : `/${role}`);
  }, [navigate, location, role, base]);
  const back = useCallback(() => backToList(navigate, location, base), [navigate, location, base]);
  // A chat entry reached any other way (the class page, a notification, a typed address) is put into that shape once.
  const wantClass = params.get('class');
  const wantPerson = params.get('person');
  useChatHistoryShape({ base, home: `/${role}`, threadId, skip: Boolean(wantClass || wantPerson) });

  const loadList = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const { data, error } = await fetchMyChats();
      if (error) setListError(true);
      else { const list = Array.isArray(data) ? data : []; setChats(list); setList(listKey, list); setListError(false); }
    } catch { setListError(true); } finally { busy.current = false; }
  }, [listKey]);

  const live = useLiveStatus() === 'live';
  useLiveRefresh(['chat'], loadList);
  useEffect(() => {
    loadList();
    const tick = () => { if (document.visibilityState === 'visible') loadList(); };
    const timer = setInterval(tick, live ? LIST_EVERY_LIVE_MS : LIST_EVERY_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [loadList, live]);

  // ?class= / ?person= → the conversation's own address, in the same place in the history
  useEffect(() => {
    if (!wantClass && !wantPerson) return undefined;
    let live = true;
    setOpening('busy');
    openChat(wantClass ? 'class' : 'direct', wantClass ?? wantPerson).then(({ data, error }) => {
      if (!live) return;
      if (error || !data?.ok) { setOpening('failed'); return; }
      setOpening(null);
      if (location.state?.fromList) navigate(`${base}/${data.thread_id}`, { replace: true, state: location.state });
      else normalizeChat(navigate, location, { base, home: `/${role}`, threadId: data.thread_id });
      loadList();
    }, () => { if (live) setOpening('failed'); });
    return () => { live = false; };
  }, [wantClass, wantPerson, base, navigate, loadList]); // eslint-disable-line react-hooks/exhaustive-deps

  const unreadAll = (shown ?? []).reduce((n, c) => n + (Number(c.unread) || 0), 0);
  // The header: the open conversation's own details once it has them, until then its row in the list.
  const [convHead, setConvHead] = useState(null);
  const [slot, setSlot] = useState(null);
  const chrome = useMemo(() => ({ slot, setHead: setConvHead }), [slot]);
  const row = threadId ? (chats ?? []).find((c) => c.thread_id === threadId) : null;
  const head = threadId
    ? (convHead?.threadId === threadId ? convHead : row ? headFromRow(row) : { mode: 'conv', title: t.title })
    : { mode: 'list', title: t.title, sub: opening === 'busy' ? t.opening : unreadAll > 0 ? t.unread(unreadAll) : null };

  const open = opening === 'busy' ? <ConversationSkeleton />
    : opening === 'failed' ? <EmptyState icon={MessagesSquare} title={t.title} body={t.notFound} />
      : threadId ? (
        <Guard key={threadId}>
          <Conversation threadId={threadId} role={role} base={base} onActivity={loadList}
            cacheKey={profile.id ? `${profile.id}:${threadId}` : null} />
        </Guard>
      )
        : <div className={styles.pickOne}><EmptyState icon={MessagesSquare} title={t.title} body={t.pickOne} tone="sky" /></div>;

  // On a phone the list and a conversation take turns; the one that comes in slides in (forward from the left, back
  // from the right, as Hebrew reads). Not on the first draw, which already rises in with the whole chat.
  const mode = threadId || opening ? 'conversation' : 'list';
  const firstMode = useRef(mode);
  const [moved, setMoved] = useState(false);
  useEffect(() => { if (mode !== firstMode.current) setMoved(true); }, [mode]);

  // The page fills what is left of the window below its own top (banner, top bar and course tabs differ by role and
  // screen) and above the phone's tab bar, so only the message list scrolls. Measured, not guessed.
  const pageRef = useRef(null);
  useLayoutEffect(() => {
    const el = pageRef.current; if (!el) return undefined;
    const fit = () => {
      const root = el.closest('[data-scroll-root]');
      const top = el.getBoundingClientRect().top + (root?.scrollTop ?? 0) + window.scrollY;
      const bar = document.querySelector('[data-tabbar]');
      const below = bar && bar.offsetParent ? bar.getBoundingClientRect().height : 0;
      const gap = parseFloat(getComputedStyle(el).getPropertyValue('--chat-gap')) || 24;
      el.style.setProperty('--chat-h', `${Math.max(0, Math.floor(window.innerHeight - top - below - gap))}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    // On a phone the chat covers the screen: the page underneath does not scroll meanwhile.
    const root = document.documentElement; const before = root.style.overflow;
    const phone = window.matchMedia?.(PHONE);
    const lock = () => { root.style.overflow = phone?.matches ? 'hidden' : before; };
    lock(); phone?.addEventListener?.('change', lock);
    return () => { window.removeEventListener('resize', fit); phone?.removeEventListener?.('change', lock); root.style.overflow = before; };
  }, []);

  useFitVisibleScreen(pageRef, PHONE);

  return (
    <ChatChrome.Provider value={chrome}>
      <div ref={pageRef} className={styles.page} data-open={mode} data-moved={moved ? '' : undefined}>
        <ChatHeader head={head} onBack={threadId ? back : null} onClose={close} slotRef={setSlot} />
        <ChatList chats={listError ? chats : shown} error={listError} onRetry={loadList} role={role} base={base} activeId={threadId ?? null} />
        <section className={styles.pane} aria-label={t.title}>{open}</section>
      </div>
    </ChatChrome.Provider>
  );
}

function headFromRow(c) {
  return {
    mode: 'conv', kind: c.kind === 'class' ? 'class' : 'direct', seed: c.kind === 'class' ? c.class_id : c.person_id, title: c.title,
    sub: c.kind === 'class' ? [t.classChat, c.course_title].filter(Boolean).join(' · ') : t.personalChat,
  };
}

// If something in one conversation fails to draw, only that pane shows an error (with a retry), not a blank app.
class Guard extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error(error); } // eslint-disable-line no-console
  render() {
    return this.state.failed ? <ErrorState message={t.failed} onRetry={() => this.setState({ failed: false })} /> : this.props.children;
  }
}
