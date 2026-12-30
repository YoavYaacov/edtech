import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A fake Realtime: every channel records its handlers and lets the test drive its join status and its pings.
const made = [];
const removed = [];
const fake = {
  channel: vi.fn((topic, opts) => {
    const ch = { topic, opts, handlers: [], status: null,
      on(type, filter, fn) { this.handlers.push({ type, filter, fn }); return this; },
      subscribe(cb) { this.status = cb; return this; },
      ping(payload) { this.handlers.forEach((h) => h.fn({ payload })); } };
    made.push(ch);
    return ch;
  }),
  removeChannel: vi.fn((ch) => { removed.push(ch.topic); }),
  realtime: { setAuth: vi.fn(() => Promise.resolve()) },
};
let demo = false;
vi.mock('../supabaseClient', () => ({ get supabase() { return fake; } }));
vi.mock('../../demo/demoMode', () => ({ isDemoActive: () => demo }));

const live = await import('../live');
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

function Shell({ topics }) { live.useLiveConnection(true); live.useLiveTopics(topics); return null; }
function Screen({ kinds, reload, filter }) { live.useLiveRefresh(kinds, reload, { filter, delay: 10 }); return null; }

beforeEach(() => { made.length = 0; removed.length = 0; demo = false; vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { live.__resetLive(); vi.useRealTimers(); });

describe('live updates', () => {
  it('joins each wanted topic once, as a private channel', async () => {
    render(<><Shell topics={['u:me', 'c:k1']} /><Shell topics={['c:k1']} /></>);
    await flush();
    expect(made.map((c) => c.topic).sort()).toEqual(['c:k1', 'u:me']);
    expect(made.every((c) => c.opts.config.private === true)).toBe(true);
  });

  it('a ping of a matching kind reloads the screen, once for a burst', async () => {
    const reload = vi.fn();
    render(<><Shell topics={['c:k1']} /><Screen kinds={['files']} reload={reload} filter={live.forClass('k1')} /></>);
    await flush();
    act(() => { made[0].ping({ k: 'files' }); made[0].ping({ k: 'files' }); made[0].ping({ k: 'board' }); });
    await act(async () => { vi.advanceTimersByTime(20); });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a ping on another class channel is ignored by a class filter', async () => {
    const reload = vi.fn();
    render(<><Shell topics={['c:k1', 'c:k2']} /><Screen kinds={['files']} reload={reload} filter={live.forClass('k1')} /></>);
    await flush();
    act(() => { made.find((c) => c.topic === 'c:k2').ping({ k: 'files' }); });
    await act(async () => { vi.advanceTimersByTime(20); });
    expect(reload).not.toHaveBeenCalled();
  });

  it('turns live on join, and asks every screen to catch up after a rejoin', async () => {
    const reload = vi.fn();
    render(<><Shell topics={['u:me']} /><Screen kinds={['chat']} reload={reload} filter={(e) => e.t === 'x'} /></>);
    await flush();
    act(() => { made[0].status('SUBSCRIBED'); });
    await act(async () => { vi.advanceTimersByTime(20); });
    expect(reload).not.toHaveBeenCalled();
    act(() => { made[0].status('TIMED_OUT'); made[0].status('SUBSCRIBED'); });
    await act(async () => { vi.advanceTimersByTime(20); });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a refused channel is dropped and not asked again right away', async () => {
    render(<Shell topics={['c:k1']} />);
    await flush();
    act(() => { made[0].status('CHANNEL_ERROR'); });
    await flush();
    expect(removed).toEqual(['c:k1']);
    expect(made).toHaveLength(1);
  });

  it('leaves channels when nothing wants them', async () => {
    const { unmount } = render(<Shell topics={['c:k1']} />);
    await flush();
    unmount();
    expect(removed).toContain('c:k1');
  });

  it('does nothing in demo mode', async () => {
    demo = true;
    render(<Shell topics={['u:me']} />);
    await flush();
    expect(made).toHaveLength(0);
  });
});
