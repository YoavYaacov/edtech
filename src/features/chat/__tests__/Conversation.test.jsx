import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  fetchThreadInfo: vi.fn(), fetchFeed: vi.fn(), markRead: vi.fn(() => Promise.resolve({ data: null, error: null })),
  sendMessage: vi.fn(), purgeExpired: vi.fn(() => Promise.resolve({ data: { ok: true }, error: null })),
  deleteMessage: vi.fn(), setPinned: vi.fn(), setMuted: vi.fn(), setWriteBlock: vi.fn(), reportMessage: vi.fn(),
  dismissReports: vi.fn(), setRetention: vi.fn(),
  fetchNotifyState: vi.fn(() => Promise.resolve({ data: { ok: true, can_mute: true, muted: false }, error: null })), setNotifyMuted: vi.fn(),
}));
vi.mock('../chatApi', () => api);
const push = vi.hoisted(() => ({ notifyChatMessage: vi.fn() }));
vi.mock('../../../lib/push', () => push);
vi.mock('../../../components/markdown/Markdown', () => ({ default: ({ children }) => <p>{children}</p> }));

import Conversation from '../Conversation';
import { ChatChrome } from '../ChatHeader';
import { clearChatCache } from '../chatCache';

const msg = (id, body, extra = {}) => ({ id, body, deleted: false, author_name: 'נועה כהן', author_id: 's1', mine: false, from_teacher: false,
  pinned: false, created_at: '2026-12-15T10:00:00Z', updated_at: '2026-12-15T10:00:00Z', reports: 0, reported: false, ...extra });
const feed = (messages, extra = {}) => ({ data: { ok: true, messages, pinned: [], can_write: true, muted: false, blocked: false, has_more: false, now: '2026-12-15T10:05:00Z', ...extra }, error: null });

function show(role = 'teacher') {
  return render(<MemoryRouter><Conversation threadId="t1" role={role} base={`/${role}/chat`} /></MemoryRouter>);
}

describe('Conversation', () => {
  beforeEach(() => { vi.clearAllMocks(); clearChatCache(); });

  it('shows the class chat with its messages and marks it read', async () => {
    api.fetchThreadInfo.mockResolvedValue({ data: { ok: true, kind: 'class', role: 'teacher', title: 'יא׳ 1', course_title: 'מתמטיקה', members: 30, class_id: 'k1', blocked: [], retention_months: 12 }, error: null });
    api.fetchFeed.mockResolvedValue(feed([msg('m1', 'שלום לכולם'), msg('m2', 'יש שאלה', { reports: 2 })]));
    show();
    expect(await screen.findByText('שלום לכולם')).toBeTruthy();
    expect(screen.getByText('יא׳ 1')).toBeTruthy();
    expect(screen.getByText('מתמטיקה · 30 תלמידים והמורה')).toBeTruthy();
    expect(screen.getByText('2 דיווחים')).toBeTruthy();
    await waitFor(() => expect(api.markRead).toHaveBeenCalledWith('t1'));
  });

  it('the once-a-day cleanup does not break the first open (the real client returns a thenable with no .catch)', async () => {
    sessionStorage.clear();
    api.purgeExpired.mockReturnValue({ then: (ok) => Promise.resolve(ok({ data: { ok: true }, error: null })) });
    api.fetchThreadInfo.mockResolvedValue({ data: { ok: true, kind: 'class', role: 'teacher', title: 'יא׳ 1', members: 3, class_id: 'k1', blocked: [] }, error: null });
    api.fetchFeed.mockResolvedValue(feed([msg('m1', 'שלום')]));
    show();
    expect(await screen.findByText('שלום')).toBeTruthy();
    await waitFor(() => expect(api.purgeExpired).toHaveBeenCalledTimes(1));
  });

  it('sends the text and clears the box; a muted class chat tells the student it is closed', async () => {
    api.fetchThreadInfo.mockResolvedValue({ data: { ok: true, kind: 'direct', role: 'student', title: 'דנה לוי', person_id: 'a1' }, error: null });
    api.fetchFeed.mockResolvedValue(feed([]));
    api.sendMessage.mockResolvedValue({ data: { ok: true, id: 'x' }, error: null });
    show('student');
    const box = await screen.findByRole('textbox', { name: 'כתיבת הודעה' });
    fireEvent.change(box, { target: { value: '  היי  ' } });
    await act(async () => { fireEvent.submit(box.closest('form')); });
    expect(api.sendMessage).toHaveBeenCalledWith('t1', 'היי');
    expect(push.notifyChatMessage).toHaveBeenCalledWith('x'); // phone notification for the other side (M23)
    expect(box.value).toBe('');
  });

  it('the keyboard stays open after Send: the button does not take the focus, and the box keeps it', async () => {
    api.fetchThreadInfo.mockResolvedValue({ data: { ok: true, kind: 'direct', role: 'student', title: 'דנה לוי', person_id: 'a1' }, error: null });
    api.fetchFeed.mockResolvedValue(feed([]));
    api.sendMessage.mockResolvedValue({ data: { ok: true, id: 'y' }, error: null });
    show('student');
    const box = await screen.findByRole('textbox', { name: 'כתיבת הודעה' });
    box.focus();
    fireEvent.change(box, { target: { value: 'שלום' } });
    const sendBtn = screen.getByRole('button', { name: 'שליחה' });
    fireEvent.pointerDown(sendBtn);
    const down = fireEvent.mouseDown(sendBtn);
    expect(down).toBe(false); // the press does not move the focus (and so does not close the phone's keyboard)
    await act(async () => { fireEvent.click(sendBtn); });
    expect(api.sendMessage).toHaveBeenCalledWith('t1', 'שלום');
    await waitFor(() => expect(box.value).toBe(''));
    expect(document.activeElement).toBe(box);
  });

  it('a student cannot write when the class chat is closed', async () => {
    api.fetchThreadInfo.mockResolvedValue({ data: { ok: true, kind: 'class', role: 'student', title: 'יא׳ 1', members: 3, class_id: 'k1' }, error: null });
    api.fetchFeed.mockResolvedValue(feed([msg('m1', 'א')], { can_write: false, muted: true }));
    show('student');
    expect(await screen.findByText('הכתיבה בצ׳אט סגורה כרגע. אפשר לקרוא.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'כתיבת הודעה' })).toBeNull();
  });

  it('a conversation the user may not open says so', async () => {
    api.fetchThreadInfo.mockResolvedValue({ data: null, error: { code: 'P0002' } });
    api.fetchFeed.mockResolvedValue({ data: null, error: { code: 'P0002' } });
    show('student');
    expect(await screen.findByText('השיחה לא נמצאה, או שאין לך גישה אליה.')).toBeTruthy();
  });

  it('while loading it shows placeholder bubbles, not a spinner page', async () => {
    let done; api.fetchThreadInfo.mockReturnValue(new Promise((r) => { done = r; }));
    api.fetchFeed.mockResolvedValue(feed([msg('m1', 'שלום')]));
    show();
    expect(screen.getByRole('status', { name: 'טוען…' })).toBeTruthy();
    await act(async () => { done({ data: { ok: true, kind: 'direct', role: 'teacher', title: 'דנה לוי', person_id: 'a1' }, error: null }); });
    expect(await screen.findByText('שלום')).toBeTruthy();
  });

  it('inside the chat page it hands its name to the one header, and a second visit draws at once from the last copy', async () => {
    api.fetchThreadInfo.mockResolvedValue({ data: { ok: true, kind: 'class', role: 'teacher', title: 'יא׳ 1', course_title: 'מתמטיקה', members: 3, class_id: 'k1', blocked: [] }, error: null });
    api.fetchFeed.mockResolvedValue(feed([msg('m1', 'שלום לכולם')]));
    const setHead = vi.fn();
    const slot = document.createElement('div'); document.body.appendChild(slot);
    const page = () => (
      <MemoryRouter><ChatChrome.Provider value={{ slot, setHead }}>
        <Conversation threadId="t1" role="teacher" base="/teacher/chat" cacheKey="u1:t1" />
      </ChatChrome.Provider></MemoryRouter>
    );
    const first = render(page());
    expect(await screen.findByText('שלום לכולם')).toBeTruthy();
    await waitFor(() => expect(setHead).toHaveBeenCalledWith(expect.objectContaining({ threadId: 't1', title: 'יא׳ 1', kind: 'class', seed: 'k1' })));
    expect(screen.queryByRole('heading', { name: 'יא׳ 1' })).toBeNull(); // no header of its own
    expect(slot.querySelector('button')).toBeTruthy(); // its menu sits in the chat's header
    first.unmount();
    api.fetchThreadInfo.mockReturnValue(new Promise(() => {}));
    render(page());
    expect(screen.getByText('שלום לכולם')).toBeTruthy(); // straight away, before the network answers
    slot.remove();
  });
});
