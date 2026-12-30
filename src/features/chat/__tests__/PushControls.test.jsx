import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const push = vi.hoisted(() => ({ pushState: vi.fn(), enablePush: vi.fn(), disablePush: vi.fn() }));
vi.mock('../../../lib/push', () => push);
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('../../../components/ui/Toast', () => toast);

async function load() { vi.resetModules(); return import('../PushControls'); }
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });

describe('phone notification controls (M22)', () => {
  it('off: the list offers it once; turning on hides the offer and lights the bell', async () => {
    push.pushState.mockResolvedValue('off'); push.enablePush.mockResolvedValue('on');
    const { PushBell, PushInvite } = await load();
    render(<><PushBell /><PushInvite /></>);
    const on = await screen.findByRole('button', { name: 'הפעלה' });
    expect(screen.getByText('לקבל התראה בטלפון כשמגיעה הודעה?')).toBeTruthy();
    await act(async () => { fireEvent.click(on); });
    expect(push.enablePush).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText('לקבל התראה בטלפון כשמגיעה הודעה?')).toBeNull());
    expect(screen.getByRole('button', { name: 'התראות בטלפון פועלות. הקשה מכבה' })).toBeTruthy();
    expect(toast.showToast).toHaveBeenCalledWith('התראות הופעלו במכשיר הזה');
  });

  it('the bell turns it off again', async () => {
    push.pushState.mockResolvedValue('on'); push.disablePush.mockResolvedValue('off');
    const { PushBell } = await load();
    render(<PushBell />);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'התראות בטלפון פועלות. הקשה מכבה' })); });
    expect(push.disablePush).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'התראות בטלפון כבויות. הקשה מפעילה' })).toBeTruthy();
  });

  it('dismissed offer stays away', async () => {
    push.pushState.mockResolvedValue('off');
    const { PushInvite } = await load();
    const { unmount } = render(<PushInvite />);
    fireEvent.click(await screen.findByRole('button', { name: 'לא עכשיו' }));
    expect(screen.queryByRole('button', { name: 'הפעלה' })).toBeNull();
    unmount(); render(<PushInvite />);
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'הפעלה' })).toBeNull();
  });

  it('iPhone outside the Home Screen app: explains, never asks', async () => {
    push.pushState.mockResolvedValue('install');
    const { PushBell, PushInvite } = await load();
    render(<><PushBell /><PushInvite /></>);
    expect(await screen.findByText('לקבלת התראות באייפון: פותחים את הבנתי מהאייקון במסך הבית')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'התראות בטלפון: רק מהאייקון במסך הבית' }));
    expect(push.enablePush).not.toHaveBeenCalled();
    expect(toast.showToast).toHaveBeenCalled();
  });

  it('a browser without push: no bell, no offer', async () => {
    push.pushState.mockResolvedValue('unsupported');
    const { PushBell, PushInvite } = await load();
    const { container } = render(<><PushBell /><PushInvite /></>);
    await act(async () => {});
    expect(container.textContent).toBe('');
  });
});
