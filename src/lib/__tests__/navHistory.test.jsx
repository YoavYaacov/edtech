import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { BrowserRouter, Link, Route, Routes, useSearchParams } from 'react-router-dom';
import BackLink from '../../components/ui/BackLink';
import { useNavHistory } from '../navHistory';

// A fake window scroll that behaves like a page which is only `height` px tall (content may load later).
let y = 0; let height = 5000;
beforeEach(() => {
  sessionStorage.clear(); y = 0; height = 5000;
  window.history.replaceState(null, '', '/teacher/list');
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  window.scrollTo = (_x, to) => { y = Math.min(to, Math.max(0, height - 800)); };
});
afterEach(() => vi.useRealTimers());
const scrollTo = (v) => { y = v; window.dispatchEvent(new Event('scroll')); };
const flush = (ms = 80) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

function Nav() { useNavHistory(); return null; }
function List() {
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') ?? ''; const tab = sp.get('tab') ?? 'a';
  const [items, setItems] = useState([]);
  useEffect(() => { const t = setTimeout(() => setItems(['x']), 0); return () => clearTimeout(t); }, []);
  return (
    <div>
      <input aria-label="search" value={q} onChange={(e) => setSp({ q: e.target.value, tab }, { replace: true })} />
      <button onClick={() => setSp({ q, tab: 'b' }, { replace: true })}>tabB</button>
      <p data-testid="state">{`${q}|${tab}|${items.length}`}</p>
      <Link to="/teacher/item">open</Link>
    </div>
  );
}
function Item() { return <BackLink to="/teacher/list">חזרה</BackLink>; }
const App = () => (
  <BrowserRouter><Nav />
    <Routes><Route path="/teacher/list" element={<List />} /><Route path="/teacher/item" element={<Item />} /></Routes>
  </BrowserRouter>
);

describe('back navigation state', () => {
  it('restores search, tab and scroll position when coming back from an item', async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText('search'), 'ab');
    await userEvent.click(screen.getByText('tabB'));
    scrollTo(1200); await flush(40);
    await userEvent.click(screen.getByText('open'));
    expect(y).toBe(0); // a new screen starts at the top
    await userEvent.click(screen.getByText('חזרה'));
    await flush();
    expect(screen.getByTestId('state').textContent.startsWith('ab|b|')).toBe(true);
    expect(y).toBe(1200);
  });
  it('restores scroll even when the content loads late (page is short at first)', async () => {
    render(<App />);
    scrollTo(1500); await flush(40);
    await userEvent.click(screen.getByText('open'));
    height = 800;
    await userEvent.click(screen.getByText('חזרה'));
    setTimeout(() => { height = 5000; }, 200);
    await flush(600);
    expect(y).toBe(1500);
  });
  it('stops fighting the user: no restore after they scroll', async () => {
    render(<App />);
    scrollTo(1500); await flush(40);
    await userEvent.click(screen.getByText('open'));
    height = 800;
    await userEvent.click(screen.getByText('חזרה'));
    await screen.findByTestId('state'); // going back is async (popstate): the user can only scroll once the list is on screen
    window.dispatchEvent(new Event('wheel'));
    setTimeout(() => { height = 5000; }, 200);
    await flush(600);
    expect(y).not.toBe(1500);
  });
});
