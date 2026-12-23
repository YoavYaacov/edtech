import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { embedUrl, parseStart, parseYouTube } from '../youtube';
import SmartLink from '../SmartLink';
import { InlineVideoContext, InlineVideoSlot, VideoChipItem, scrollDelta, useInlineVideo } from '../InlineVideo';
import Markdown from '../../markdown/Markdown';

Element.prototype.scrollIntoView ||= function () {};
afterEach(cleanup);

const ID = 'aBcDeFgHi_1';

describe('parseYouTube', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, { id: ID, start: 0, vertical: false }],
    [`https://m.youtube.com/watch?v=${ID}&t=90`, { id: ID, start: 90 }],
    [`https://youtu.be/${ID}?t=1m30s`, { id: ID, start: 90 }],
    [`https://youtu.be/${ID}?si=abc`, { id: ID }],
    [`https://www.youtube.com/shorts/${ID}`, { id: ID, vertical: true }],
    [`https://youtube.com/live/${ID}`, { id: ID }],
    [`https://www.youtube.com/embed/${ID}?start=12`, { id: ID, start: 12 }],
    [`https://www.youtube-nocookie.com/embed/${ID}`, { id: ID }],
    [`https://www.youtube.com/watch?v=${ID}#t=1h2m3s`, { id: ID, start: 3723 }],
    [`https://www.youtube.com/watch?v=${ID}&list=PLabcdefghij`, { id: ID, list: 'PLabcdefghij' }],
    ['https://www.youtube.com/playlist?list=PLabcdefghij', { id: null, list: 'PLabcdefghij' }],
  ])('%s', (url, want) => {
    expect(parseYouTube(url)).toMatchObject(want);
  });

  it.each([
    'https://www.youtube.com/@someChannel',
    'https://www.youtube.com/results?search_query=math',
    'https://www.youtube.com/watch?v=short',
    'https://notyoutube.com/watch?v=aBcDeFgHi_1',
    'https://youtube.com.evil.org/watch?v=aBcDeFgHi_1',
    'https://www.example.com/video',
    'javascript:alert(1)',
    '',
    undefined,
  ])('not a video: %s', (url) => {
    expect(parseYouTube(url)).toBeNull();
  });

  it('reads start times and builds the watch address back', () => {
    expect(parseStart('75')).toBe(75);
    expect(parseStart('2m')).toBe(120);
    expect(parseStart('x')).toBe(0);
    expect(parseYouTube(`https://youtu.be/${ID}?t=45`).watchUrl).toBe(`https://www.youtube.com/watch?v=${ID}&t=45s`);
  });

  it('embeds through youtube-nocookie, inline, with the start time', () => {
    const u = new URL(embedUrl(parseYouTube(`https://youtu.be/${ID}?t=45`), 'https://app.example'));
    expect(u.origin).toBe('https://www.youtube-nocookie.com');
    expect(u.pathname).toBe(`/embed/${ID}`);
    expect(u.searchParams.get('start')).toBe('45');
    expect(u.searchParams.get('playsinline')).toBe('1');
    expect(u.searchParams.get('origin')).toBe('https://app.example');
    expect(new URL(embedUrl(parseYouTube('https://www.youtube.com/playlist?list=PLabcdefghij'))).pathname).toBe('/embed/videoseries');
  });
});

function Place({ children }) {
  const player = useInlineVideo();
  return (
    <InlineVideoContext.Provider value={player.ctx}>
      {children}
      <InlineVideoSlot player={player} />
    </InlineVideoContext.Provider>
  );
}

describe('scrolling the frame into view', () => {
  const band = { top: 100, bottom: 800 };
  it('leaves a frame that already fits', () => expect(scrollDelta(200, 300, band)).toBe(0));
  it('scrolls down just enough to show its bottom above the tab bar', () => expect(scrollDelta(600, 300, band)).toBe(600 + 300 - (800 - 12)));
  it('scrolls up when its top hides under the top bar', () => expect(scrollDelta(50, 200, band)).toBe(50 - 112));
  it('a frame taller than the screen lines up its top', () => expect(scrollDelta(400, 900, band)).toBe(400 - 112));
});

const frameEl = () => document.querySelector('iframe');
const waitFrame = () => waitFor(() => expect(frameEl()).not.toBeNull());

describe('SmartLink + inline frame', () => {
  it('a YouTube link opens a frame inside the page; the X and a second tap close it (after folding away)', async () => {
    render(<Place><SmartLink href={`https://youtu.be/${ID}`} title="סרטון">סרטון</SmartLink></Place>);
    const a = screen.getByRole('link', { name: 'סרטון' });
    expect(a.getAttribute('href')).toBe(`https://youtu.be/${ID}`);
    fireEvent.click(a);
    expect(a.getAttribute('aria-expanded')).toBe('true');
    // the placeholder shows at once; YouTube's player is created after the opening
    expect(document.querySelector('[data-state]')).not.toBeNull();
    await waitFrame();
    expect(frameEl().getAttribute('src')).toContain(`youtube-nocookie.com/embed/${ID}`);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('link', { name: 'פתיחה ביוטיוב' }).getAttribute('href')).toBe(`https://www.youtube.com/watch?v=${ID}`);
    fireEvent.click(screen.getByRole('button', { name: 'סגירת הסרטון' }));
    expect(a.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(frameEl()).toBeNull());
    fireEvent.click(a);
    await waitFrame();
    fireEvent.click(a);
    await waitFor(() => expect(frameEl()).toBeNull());
  });

  it('the back button closes the video and leaves the page where it was', async () => {
    render(<Place><SmartLink href={`https://youtu.be/${ID}`}>v</SmartLink></Place>);
    fireEvent.click(screen.getByRole('link', { name: 'v' }));
    expect(window.history.state?.hevantiVideo).toBeTruthy();
    act(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
    await waitFor(() => expect(document.querySelector('[data-state]')).toBeNull());
  });

  it('Ctrl-click, other sites, and links outside a frame place keep the normal new tab', () => {
    render(<><Place><SmartLink href={`https://youtu.be/${ID}`}>v</SmartLink><SmartLink href="https://www.example.com/x">x</SmartLink></Place>
      <SmartLink href={`https://youtu.be/${ID}`}>alone</SmartLink></>);
    fireEvent.click(screen.getByRole('link', { name: 'v' }), { ctrlKey: true });
    fireEvent.click(screen.getByRole('link', { name: 'x' }));
    fireEvent.click(screen.getByRole('link', { name: 'alone' }));
    expect(document.querySelector('[data-state]')).toBeNull();
    expect(screen.getByRole('link', { name: 'x' }).getAttribute('target')).toBe('_blank');
  });

  it('when the owner blocks playing on other sites, says so and offers YouTube', async () => {
    render(<Place><SmartLink href={`https://youtu.be/${ID}`}>v</SmartLink></Place>);
    fireEvent.click(screen.getByRole('link', { name: 'v' }));
    await waitFrame();
    const win = frameEl().contentWindow;
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://www.youtube-nocookie.com', source: win, data: JSON.stringify({ event: 'onError', info: 150 }) }));
    });
    expect(screen.getByText('בעל הסרטון לא מאפשר לנגן אותו מחוץ ליוטיוב.')).toBeTruthy();
    expect(frameEl()).toBeNull();
    expect(screen.getAllByRole('link', { name: 'פתיחה ביוטיוב' })).toHaveLength(2);
  });

  it('ignores the same message from another origin', async () => {
    render(<Place><SmartLink href={`https://youtu.be/${ID}`}>v</SmartLink></Place>);
    fireEvent.click(screen.getByRole('link', { name: 'v' }));
    await waitFrame();
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.example', data: JSON.stringify({ event: 'onError', info: 150 }) }));
    });
    expect(frameEl()).not.toBeNull();
  });

  it('YouTube links in Markdown (board posts, chat) open a frame under the text, with no second title', async () => {
    render(<Markdown>{`צפו [בסרטון](https://www.youtube.com/watch?v=${ID}) לפני השיעור`}</Markdown>);
    fireEvent.click(screen.getByRole('link', { name: 'בסרטון' }));
    await waitFrame();
    expect(screen.getAllByText('בסרטון')).toHaveLength(1);
  });
});

describe('VideoChipItem: the pill grows into the player', () => {
  function Card({ links }) {
    const player = useInlineVideo();
    return (
      <ul ref={player.listRef}>
        {links.map((l) => <VideoChipItem key={l.url} link={l} player={player} chipClassName="chip" />)}
      </ul>
    );
  }
  it('the same link becomes the panel: one title, tools, frame; X folds it back into a pill', async () => {
    render(<Card links={[{ url: `https://youtu.be/${ID}`, title: 'סדרות חשבוניות' }]} />);
    fireEvent.click(screen.getByRole('link', { name: 'סדרות חשבוניות' }));
    const panel = screen.getByRole('region', { name: 'סדרות חשבוניות' });
    expect(panel.tagName).toBe('LI');
    expect(screen.getAllByText('סדרות חשבוניות')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'סדרות חשבוניות' }).getAttribute('aria-expanded')).toBe('true');
    await waitFrame();
    fireEvent.click(screen.getByRole('button', { name: 'סגירת הסרטון' }));
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    expect(screen.getByRole('link', { name: 'סדרות חשבוניות' }).getAttribute('aria-expanded')).toBe('false');
  });
});
