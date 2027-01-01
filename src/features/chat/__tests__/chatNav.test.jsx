import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useNavHistory } from '../../../lib/navHistory';
import { backToList, convLinkProps, leaveChat, useChatHistoryShape } from '../chatNav';

// A stand-in for the chat page with the real history rules: the list of conversations, the open one, the back arrow
// and the X. The browser's Back (Android's Back) is window.history.back().
const BASE = '/teacher/chat';
function Nav() { useNavHistory(); return null; }
function Chat() {
  const { threadId } = useParams(); const location = useLocation(); const navigate = useNavigate();
  useChatHistoryShape({ base: BASE, home: '/teacher', threadId });
  const link = convLinkProps(location);
  return (
    <div>
      <p data-testid="where">{threadId ? `conv:${threadId}` : 'list'}</p>
      {['a', 'b', 'c'].map((id) => <Link key={id} to={`${BASE}/${id}`} {...link}>{`open-${id}`}</Link>)}
      {threadId && <button type="button" onClick={() => backToList(navigate, location, BASE)}>arrow</button>}
      <button type="button" onClick={() => leaveChat(navigate, location, '/teacher')}>x</button>
    </div>
  );
}
function Screen({ name }) {
  const { pathname } = useLocation();
  return (
    <div>
      <p data-testid="where">{name}</p>
      <Link to={BASE} state={{ chatFrom: pathname, chatOut: 1 }}>chat-icon</Link>
      <Link to={`${BASE}/b`}>class-chat</Link>
      <Link to="/teacher/class">to-class</Link>
    </div>
  );
}
const App = () => (
  <BrowserRouter><Nav />
    <Routes>
      <Route path="/teacher" element={<Screen name="home" />} />
      <Route path="/teacher/class" element={<Screen name="class" />} />
      <Route path={BASE} element={<Chat />} />
      <Route path={`${BASE}/:threadId`} element={<Chat />} />
    </Routes>
  </BrowserRouter>
);

const where = () => screen.getByTestId('where').textContent;
const back = async (expected) => {
  await act(async () => { window.history.back(); });
  await waitFor(() => expect(where()).toBe(expected));
};

beforeEach(() => { sessionStorage.clear(); window.history.replaceState(null, '', '/teacher'); });

describe('chat back order (as in WhatsApp)', () => {
  it('Back goes conversation → list → the screen the chat was opened from, never through earlier conversations', async () => {
    render(<App />);
    await userEvent.click(screen.getByText('to-class'));
    await userEvent.click(screen.getByText('chat-icon'));
    await userEvent.click(screen.getByText('open-a'));
    expect(where()).toBe('conv:a');
    // the arrow back to the list and into another conversation, twice
    // the arrow goes back in the history (popstate arrives a moment later)
    await userEvent.click(screen.getByText('arrow'));
    await waitFor(() => expect(where()).toBe('list'));
    await userEvent.click(screen.getByText('open-b'));
    await userEvent.click(screen.getByText('arrow'));
    await waitFor(() => expect(where()).toBe('list'));
    await userEvent.click(screen.getByText('open-c'));
    expect(where()).toBe('conv:c');
    await back('list');
    await back('class');
  });

  it('moving between conversations (side by side on a computer) does not stack them', async () => {
    render(<App />);
    await userEvent.click(screen.getByText('chat-icon'));
    await userEvent.click(screen.getByText('open-a'));
    await userEvent.click(screen.getByText('open-b'));
    await userEvent.click(screen.getByText('open-c'));
    await back('list');
    await back('home');
  });

  it('a conversation opened straight from another screen gets the list under it', async () => {
    render(<App />);
    await userEvent.click(screen.getByText('to-class'));
    await userEvent.click(screen.getByText('class-chat'));
    await waitFor(() => expect(where()).toBe('conv:b'));
    await back('list');
    await back('class');
  });

  it('the X leaves the chat back to the screen it was opened from, without leaving the chat above it', async () => {
    render(<App />);
    await userEvent.click(screen.getByText('to-class'));
    await userEvent.click(screen.getByText('chat-icon'));
    await userEvent.click(screen.getByText('open-a'));
    await userEvent.click(screen.getByText('x'));
    await waitFor(() => expect(where()).toBe('class'));
    await back('home');
  });

  it('a chat that is the first screen of the tab (a notification opened the app) gets the home screen under the list', async () => {
    window.history.replaceState(null, '', `${BASE}/a`);
    render(<App />);
    await waitFor(() => expect(where()).toBe('conv:a'));
    await back('list');
    await back('home');
  });
});
