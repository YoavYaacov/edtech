import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import BackLink from '../BackLink';
import { useNavHistory } from '../../../lib/navHistory';

function Nav() { useNavHistory(); return null; }
function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; }
function App() {
  return (
    <BrowserRouter>
      <Nav /><Where />
      <Link to="/teacher/lessons">list</Link><Link to="/teacher/lessons?q=abc">filtered</Link>
      <Link to="/teacher/lessons/1">detail</Link><Link to="/teacher/lessons/1/settings">settings</Link><Link to="/teacher/lessons/1?view=1">view</Link>
      <Routes><Route path="*" element={<BackLink to="/teacher/lessons">חזרה</BackLink>} /></Routes>
    </BrowserRouter>
  );
}
const where = () => screen.getByTestId('where').textContent;

describe('BackLink', () => {
  beforeEach(() => { sessionStorage.clear(); window.history.replaceState(null, '', '/teacher/lessons?q=abc'); });
  it('returns to the screen the user came from, keeping its search', async () => {
    render(<App />);
    await userEvent.click(screen.getByText('detail'));
    expect(where()).toBe('/teacher/lessons/1');
    await userEvent.click(screen.getByText('חזרה'));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(where()).toBe('/teacher/lessons?q=abc');
  });
  it('returns to the real origin: preview opened from the list → list; opened from settings → settings', async () => {
    render(<App />);
    await userEvent.click(screen.getByText('view'));          // list → preview
    await userEvent.click(screen.getByText('חזרה'));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(where()).toBe('/teacher/lessons?q=abc');
    await userEvent.click(screen.getByText('detail'));        // list → settings → preview
    await userEvent.click(screen.getByText('view'));
    await userEvent.click(screen.getByText('חזרה'));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(where()).toBe('/teacher/lessons/1');
  });
  it('falls back to the logical parent on direct entry', async () => {
    window.history.replaceState(null, '', '/teacher/lessons/1');
    render(<App />);
    const a = screen.getByText('חזרה').closest('a');
    expect(a.getAttribute('href')).toBe('/teacher/lessons');
    await userEvent.click(a);
    expect(where()).toBe('/teacher/lessons');
  });
});
