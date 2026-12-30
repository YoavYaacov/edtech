import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const push = vi.hoisted(() => ({ pushState: vi.fn(), enablePush: vi.fn(), disablePush: vi.fn() }));
vi.mock('../../../lib/push', () => push);
const api = vi.hoisted(() => ({ fetchNotifyState: vi.fn(), setNotifyMuted: vi.fn() }));
vi.mock('../chatApi', () => api);
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('../../../components/ui/Toast', () => toast);

async function load() { vi.resetModules(); return import('../PushControls'); }
beforeEach(() => { vi.clearAllMocks(); });

const OFF = 'הפעלת התראות בטלפון על הודעות בצ׳אט';
const ON = 'התראות בטלפון פועלות. הקשה מכבה אותן במכשיר הזה';

describe('phone notification bells (M23, M26)', () => {
  it('not allowed yet: a bell that rings softly (no text); a tap asks the phone and lights it', async () => {
    push.pushState.mockResolvedValue('off'); push.enablePush.mockResolvedValue('on');
    const { PushBell } = await load();
    const { container } = render(<PushBell />);
    const bell = await screen.findByRole('button', { name: OFF });
    expect(bell.getAttribute('data-push')).toBe('off');
    expect(container.textContent).toBe(''); // icon only, the words are in the tooltip
    await act(async () => { fireEvent.click(bell); });
    expect(push.enablePush).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: ON })).toBeTruthy();
    expect(toast.showToast).not.toHaveBeenCalled();
  });

  it('on: a tap turns this phone off again', async () => {
    push.pushState.mockResolvedValue('on'); push.disablePush.mockResolvedValue('off');
    const { PushBell } = await load();
    render(<PushBell />);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: ON })); });
    expect(push.disablePush).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: OFF })).toBeTruthy();
  });

  it('iPhone outside the Home Screen app: explains on tap, never asks', async () => {
    push.pushState.mockResolvedValue('install');
    const { PushBell } = await load();
    render(<PushBell />);
    fireEvent.click(await screen.findByRole('button', { name: 'באייפון: התראות רק מהאייקון במסך הבית' }));
    expect(push.enablePush).not.toHaveBeenCalled();
    expect(toast.showToast).toHaveBeenCalled();
  });

  it('a browser without push: no bell', async () => {
    push.pushState.mockResolvedValue('unsupported');
    const { PushBell } = await load();
    const { container } = render(<PushBell />);
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });

  it('class chat: the bell mutes and unmutes the group, for me only', async () => {
    api.fetchNotifyState.mockResolvedValue({ data: { ok: true, can_mute: true, muted: false }, error: null });
    api.setNotifyMuted.mockImplementation(async (_id, m) => ({ data: { ok: true, muted: m }, error: null }));
    const { GroupMuteBell } = await load();
    render(<GroupMuteBell threadId="k1" />);
    const bell = await screen.findByRole('button', { name: 'השתקת התראות מהקבוצה' });
    await act(async () => { fireEvent.click(bell); });
    expect(api.setNotifyMuted).toHaveBeenCalledWith('k1', true);
    const muted = await screen.findByRole('button', { name: 'הקבוצה מושתקת. הקשה מחזירה התראות' });
    await act(async () => { fireEvent.click(muted); });
    expect(api.setNotifyMuted).toHaveBeenLastCalledWith('k1', false);
  });

  it('personal chat: no bell (cannot be muted)', async () => {
    api.fetchNotifyState.mockResolvedValue({ data: { ok: true, can_mute: false, muted: false }, error: null });
    const { GroupMuteBell } = await load();
    const { container } = render(<GroupMuteBell threadId="d1" />);
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });

  it('a failed mute goes back and says so', async () => {
    api.fetchNotifyState.mockResolvedValue({ data: { ok: true, can_mute: true, muted: false }, error: null });
    api.setNotifyMuted.mockResolvedValue({ data: null, error: { message: 'x' } });
    const { GroupMuteBell } = await load();
    render(<GroupMuteBell threadId="k1" />);
    const bell = await screen.findByRole('button', { name: 'השתקת התראות מהקבוצה' });
    await act(async () => { fireEvent.click(bell); });
    expect(await screen.findByRole('button', { name: 'השתקת התראות מהקבוצה' })).toBeTruthy();
    expect(toast.showToast).toHaveBeenCalledWith('הפעולה לא הצליחה. אפשר לנסות שוב.', { kind: 'error' });
  });
});
