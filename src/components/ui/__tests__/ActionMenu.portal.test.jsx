import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ActionMenu from '../ActionMenu';

describe('ActionMenu', () => {
  it('opens outside the clipping card (portal to body), so overflow: hidden cannot cut it', () => {
    const onSelect = vi.fn();
    const { container } = render(
      <ul style={{ overflow: 'hidden' }}><li><ActionMenu label="פעולות נוספות" items={[{ label: 'ביטול פרסום', onSelect }]} /></li></ul>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'פעולות נוספות' }));
    const menu = screen.getByRole('menu');
    expect(container.contains(menu)).toBe(false);
    expect(menu.parentElement).toBe(document.body);
    fireEvent.click(screen.getByRole('menuitem', { name: 'ביטול פרסום' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
  it('a click outside closes it; a click inside the menu does not', () => {
    render(<div><span>בחוץ</span><ActionMenu label="תפריט" items={[{ label: 'א', onSelect: () => {}, disabled: true }]} /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'תפריט' }));
    fireEvent.mouseDown(screen.getByRole('menuitem', { name: 'א' }));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(screen.getByText('בחוץ'));
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
