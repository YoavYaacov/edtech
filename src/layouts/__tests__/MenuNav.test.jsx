import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Home, BookOpen } from 'lucide-react';
import MenuNav, { splitForTabs, useActiveTo } from '../MenuNav';

vi.mock('../../routes/lazyPages', () => ({ preloadPath: vi.fn() }));
import { preloadPath } from '../../routes/lazyPages';

const items = [{ to: '/t', label: 'בית', icon: Home, end: true }, { to: '/t/q', label: 'שאלות', icon: BookOpen }];
function Nav() {
  const { activeTo, press } = useActiveTo(items); const { pathname } = useLocation();
  return (<><p data-testid="path">{pathname}</p>
    <MenuNav items={items} activeTo={activeTo} press={press} variant="side" label="תפריט" itemClass="i" activeClass="on" /></>);
}
const setup = () => render(<MemoryRouter initialEntries={['/t']}><Routes><Route path="*" element={<Nav />} /></Routes></MemoryRouter>);
const active = () => document.querySelector('[data-active="true"]').textContent;

describe('MenuNav', () => {
  it('marks the current item', () => { setup(); expect(active()).toBe('בית'); });
  it('highlights the pressed item at once, before the address changes (pointer down)', () => {
    setup();
    fireEvent.pointerDown(screen.getByRole('link', { name: 'שאלות' }), { button: 0 });
    expect(active()).toBe('שאלות');
    expect(screen.getByTestId('path').textContent).toBe('/t'); // navigation has not happened yet
  });
  it('follows rapid presses by retargeting, then settles on the address', () => {
    setup();
    fireEvent.pointerDown(screen.getByRole('link', { name: 'שאלות' }), { button: 0 });
    fireEvent.pointerDown(screen.getByRole('link', { name: 'בית' }), { button: 0 });
    expect(active()).toBe('בית');
    fireEvent.click(screen.getByRole('link', { name: 'שאלות' }));
    expect(active()).toBe('שאלות'); expect(screen.getByTestId('path').textContent).toBe('/t/q');
  });
  it('preloads the screen when the pointer or focus arrives', () => {
    setup();
    fireEvent.pointerEnter(screen.getByRole('link', { name: 'שאלות' }));
    expect(preloadPath).toHaveBeenCalledWith('/t/q');
  });
});

describe('bottom bar with many destinations', () => {
  const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((k, i) => ({ to: `/t/${k}`, label: `פריט ${k}`, icon: Home, primary: i < 4 }));
  it('keeps at most 4 primary items and moves the rest behind "עוד"', () => {
    const { shown, more } = splitForTabs(many);
    expect(shown.map((i) => i.to)).toEqual(['/t/a', '/t/b', '/t/c', '/t/d']); expect(more.map((i) => i.to)).toEqual(['/t/e', '/t/f']);
  });
  it('shows everything when there are 5 or fewer', () => { expect(splitForTabs(many.slice(0, 5)).more).toEqual([]); });
  it('opens the extra destinations, marks "עוד" active on one of them, and closes after choosing', () => {
    function T() { const { activeTo, press } = useActiveTo(many); return <MenuNav items={many} activeTo={activeTo} press={press} variant="tab" label="תפריט" itemClass="i" activeClass="on" />; }
    render(<MemoryRouter initialEntries={['/t/a']}><Routes><Route path="*" element={<T />} /></Routes></MemoryRouter>);
    const btn = screen.getByRole('button', { name: 'עוד' });
    expect(screen.queryByRole('link', { name: 'פריט e' })).toBeNull();
    fireEvent.click(btn); fireEvent.click(screen.getByRole('link', { name: 'פריט e' }));
    expect(screen.queryByRole('link', { name: 'פריט f' })).toBeNull();
    expect(screen.getByRole('button', { name: 'עוד' }).getAttribute('data-active')).toBe('true');
  });
});

describe('collapsed sidebar', () => {
  it('keeps every item reachable by name (label for screen readers) when collapsed', () => {
    render(<MemoryRouter><MenuNav items={items} activeTo="/t" press={() => {}} variant="side" collapsed label="תפריט" itemClass="i" activeClass="on" /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'שאלות' })).toBeTruthy();
  });
});
