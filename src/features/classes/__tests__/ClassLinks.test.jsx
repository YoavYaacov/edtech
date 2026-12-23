import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { hostOf, moveId, normalizeUrl } from '../classLinks';

const ok = (data) => Promise.resolve({ data, error: null });
const api = vi.hoisted(() => ({ listClassLinks: vi.fn(), addClassLink: vi.fn(), updateClassLink: vi.fn(), deleteClassLink: vi.fn(), reorderClassLinks: vi.fn() }));
vi.mock('../classesApi', () => api);
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

import ClassLinks from '../ClassLinks';

const rows = [
  { id: 'l1', title: 'אתר הספר', url: 'https://www.example.com/book', position: 0 },
  { id: 'l2', title: 'דף נוסחאות', url: 'https://files.example.org/f.pdf', position: 1 },
];
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.listClassLinks.mockReturnValue(ok(rows));
  ['addClassLink', 'updateClassLink', 'reorderClassLinks'].forEach((k) => api[k].mockReturnValue(ok({ ok: true })));
  api.deleteClassLink.mockReturnValue(ok(null));
});

describe('link helpers', () => {
  it('adds https:// when missing, refuses http and junk', () => {
    expect(normalizeUrl('www.example.com/a')).toEqual({ url: 'https://www.example.com/a' });
    expect(normalizeUrl(' HTTPS://x.org ')).toEqual({ url: 'https://x.org' });
    expect(normalizeUrl('http://x.org')).toEqual({ reason: 'not_https' });
    expect(normalizeUrl('')).toEqual({ reason: 'bad_url' });
    expect(normalizeUrl('https:// spaced')).toEqual({ reason: 'bad_url' });
    expect(normalizeUrl('javascript:alert(1)')).toEqual({ reason: 'bad_url' });
  });
  it('shows the host and moves ids', () => {
    expect(hostOf('https://www.example.com/x')).toBe('example.com');
    expect(moveId(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveId(['a', 'b'], 'a', -1)).toBeNull();
  });
});

describe('ClassLinks', () => {
  it('student: links open in a new tab, no editing', async () => {
    render(<ClassLinks classId="k1" />);
    const a = await screen.findByRole('link', { name: 'אתר הספר' });
    expect(a.getAttribute('href')).toBe('https://www.example.com/book');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(screen.queryByRole('button', { name: 'הוספת קישור' })).toBeNull();
    expect(screen.queryByRole('button', { name: /פעולות על/ })).toBeNull();
  });

  it('teacher adds a link; the address gets https:// and the list reloads', async () => {
    render(<ClassLinks classId="k1" isTeacher />);
    fireEvent.click(await screen.findByRole('button', { name: 'הוספת קישור' }));
    fireEvent.change(screen.getByLabelText('שם הקישור'), { target: { value: ' תיקייה ' } });
    fireEvent.change(screen.getByLabelText('כתובת'), { target: { value: 'drive.example.com/k1' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'הוספת קישור' }).at(-1));
    await waitFor(() => expect(api.addClassLink).toHaveBeenCalledWith('k1', 'תיקייה', 'https://drive.example.com/k1'));
    await waitFor(() => expect(api.listClassLinks).toHaveBeenCalledTimes(2));
  });

  it('refuses http before calling the server, and shows a server reason', async () => {
    render(<ClassLinks classId="k1" isTeacher startAdding />);
    fireEvent.change(await screen.findByLabelText('שם הקישור'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('כתובת'), { target: { value: 'http://x.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'הוספת קישור' }));
    expect(await screen.findByText('אפשר להוסיף רק כתובות מאובטחות (https).')).toBeTruthy();
    expect(api.addClassLink).not.toHaveBeenCalled();
    api.addClassLink.mockReturnValue(ok({ ok: false, reason: 'limit' }));
    fireEvent.change(screen.getByLabelText('כתובת'), { target: { value: 'https://x.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'הוספת קישור' }));
    expect(await screen.findByText('אפשר עד 30 קישורים לכיתה.')).toBeTruthy();
  });

  it('teacher moves a link down and deletes one after confirming', async () => {
    render(<ClassLinks classId="k1" isTeacher />);
    fireEvent.keyDown(await screen.findByRole('button', { name: 'גרירה לשינוי הסדר: אתר הספר' }), { key: 'ArrowDown' });
    await waitFor(() => expect(api.reorderClassLinks).toHaveBeenCalledWith('k1', ['l2', 'l1']));
    fireEvent.click(await screen.findByRole('button', { name: 'פעולות על דף נוסחאות' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'מחיקת הקישור' }));
    fireEvent.click(await screen.findByRole('button', { name: 'מחיקת הקישור' }));
    await waitFor(() => expect(api.deleteClassLink).toHaveBeenCalledWith('l2'));
  });
});

describe('ClassLinks: YouTube', () => {
  it('a YouTube link opens a frame right under its row', async () => {
    Element.prototype.scrollIntoView ||= function () {};
    api.listClassLinks.mockReturnValue(ok([...rows, { id: 'l3', title: 'סרטון', url: 'https://youtu.be/aBcDeFgHi_1', position: 2 }]));
    render(<ClassLinks classId="k1" />);
    fireEvent.click(await screen.findByRole('link', { name: 'סרטון' }));
    await waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    const frame = document.querySelector('iframe');
    expect(frame.getAttribute('src')).toContain('youtube-nocookie.com/embed/aBcDeFgHi_1');
    expect(frame.closest('li').previousElementSibling.textContent).toContain('סרטון');
  });
});
