import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Home, BookOpen } from 'lucide-react';
import MenuNav, { useActiveTo } from '../MenuNav';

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
