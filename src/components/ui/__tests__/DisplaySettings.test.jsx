import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

import DisplaySettings from '../DisplaySettings';

describe('DisplaySettings', () => {
  it('changes apply immediately, persist on this device, and reset restores the defaults', () => {
    localStorage.clear();
    render(<DisplaySettings />);
    fireEvent.click(screen.getByRole('button', { name: 'תצוגה והנגשה' }));
    fireEvent.click(screen.getByRole('radio', { name: 'כהה' }));
    fireEvent.click(screen.getByRole('radio', { name: 'גדול מאוד' }));
    fireEvent.click(screen.getByRole('switch', { name: 'ניגודיות גבוהה' }));
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.font).toBe('3');
    expect(root.getAttribute('data-contrast')).toBe('high');
    expect(JSON.parse(localStorage.getItem('hevanti.display.v1'))).toMatchObject({ theme: 'dark', font: 3, contrast: true });
    fireEvent.click(screen.getByRole('button', { name: 'איפוס' }));
    expect(root.dataset.font).toBe('1');
    expect(root.hasAttribute('data-contrast')).toBe(false);
    expect(localStorage.getItem('hevanti.display.v1')).toBeNull();
  });
});
