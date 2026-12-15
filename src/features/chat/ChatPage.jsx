import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { MessagesSquare } from 'lucide-react';
import { ErrorState, LoadingState, EmptyState } from '../../components/ui/States';
import { useAuth } from '../auth/AuthProvider';
import { chat as t } from '../../i18n/he';
import { fetchMyChats, openChat } from './chatApi';
import ChatList from './ChatList';
import Conversation from './Conversation';
import styles from './chat.module.css';

// /teacher/chat[/:threadId] and /student/chat[/:threadId]. ?class=<id> or ?person=<id> finds or starts that conversation
// (links from the class page and the private student's page) and replaces the address with the conversation's own.
// Desktop: the list and the open conversation side by side. Phone: the list, or the conversation with a way back.
const LIST_EVERY_MS = 15_000;

export default function ChatPage() {
  const { profile } = useAuth();
  const role = profile.role === 'teacher' ? 'teacher' : 'student';
  const base = `/${role}/chat`;
  const { threadId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [chats, setChats] = useState(null); // null = first load
  const [listError, setListError] = useState(false);
  const [opening, setOpening] = useState(null); // null | 'busy' | 'failed'
  const busy = useRef(false);

  const loadList = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const { data, error } = await fetchMyChats();
      if (error) setListError(true); else { setChats(Array.isArray(data) ? data : []); setListError(false); }
    } catch { setListError(true); } finally { busy.current = false; }
  }, []);

  useEffect(() => {
    loadList();
    const tick = () => { if (document.visibilityState === 'visible') loadList(); };
    const timer = setInterval(tick, LIST_EVERY_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [loadList]);

  // ?class= / ?person= → the conversation's own address
  const wantClass = params.get('class');
  const wantPerson = params.get('person');
  useEffect(() => {
    if (!wantClass && !wantPerson) return undefined;
    let live = true;
    setOpening('busy');
    openChat(wantClass ? 'class' : 'direct', wantClass ?? wantPerson).then(({ data, error }) => {
      if (!live) return;
      if (error || !data?.ok) { setOpening('failed'); return; }
      setOpening(null);
      navigate(`${base}/${data.thread_id}`, { replace: true });
      loadList();
    }, () => { if (live) setOpening('failed'); });
    return () => { live = false; };
  }, [wantClass, wantPerson, base, navigate, loadList]);

  const open = opening === 'busy' ? <LoadingState label={t.opening} />
    : opening === 'failed' ? <EmptyState icon={MessagesSquare} title={t.title} body={t.notFound} />
      : threadId ? <Guard key={threadId}><Conversation threadId={threadId} role={role} base={base} onActivity={loadList} /></Guard>
        : <div className={styles.pickOne}><EmptyState icon={MessagesSquare} title={t.title} body={t.pickOne} tone="sky" /></div>;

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
    return () => window.removeEventListener('resize', fit);
  }, []);

  return (
    <div ref={pageRef} className={styles.page} data-open={threadId || opening ? 'conversation' : 'list'}>
      <ChatList chats={chats} error={listError} onRetry={loadList} role={role} base={base} activeId={threadId ?? null} />
      <section className={styles.pane} aria-label={t.title}>{open}</section>
    </div>
  );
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
