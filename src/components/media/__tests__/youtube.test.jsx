import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { embedUrl, parseStart, parseYouTube } from '../youtube';
import SmartLink from '../SmartLink';
import Markdown from '../../markdown/Markdown';

HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };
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

describe('SmartLink', () => {
  it('a YouTube link opens the in-app window; the X closes it', () => {
    render(<SmartLink href={`https://youtu.be/${ID}`} title="סרטון">סרטון</SmartLink>);
    const a = screen.getByRole('link', { name: 'סרטון' });
    expect(a.getAttribute('href')).toBe(`https://youtu.be/${ID}`);
    fireEvent.click(a);
    const frame = document.querySelector('iframe');
    expect(frame.getAttribute('src')).toContain(`youtube-nocookie.com/embed/${ID}`);
    expect(screen.getByRole('link', { name: 'פתיחה ביוטיוב' }).getAttribute('href')).toBe(`https://www.youtube.com/watch?v=${ID}`);
    fireEvent.click(screen.getByRole('button', { name: 'סגירת הסרטון' }));
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('Ctrl-click and other sites keep the normal new tab', () => {
    render(<><SmartLink href={`https://youtu.be/${ID}`}>v</SmartLink><SmartLink href="https://www.example.com/x">x</SmartLink></>);
    fireEvent.click(screen.getByRole('link', { name: 'v' }), { ctrlKey: true });
    fireEvent.click(screen.getByRole('link', { name: 'x' }));
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.getByRole('link', { name: 'x' }).getAttribute('target')).toBe('_blank');
  });

  it('when the owner blocks playing on other sites, says so and offers YouTube', () => {
    render(<SmartLink href={`https://youtu.be/${ID}`}>v</SmartLink>);
    fireEvent.click(screen.getByRole('link', { name: 'v' }));
    const win = document.querySelector('iframe').contentWindow;
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://www.youtube-nocookie.com', source: win, data: JSON.stringify({ event: 'onError', info: 150 }) }));
    });
    expect(screen.getByText('בעל הסרטון לא מאפשר לנגן אותו מחוץ ליוטיוב.')).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'פתיחה ביוטיוב' })).toHaveLength(2);
  });

  it('ignores the same message from another origin', () => {
    render(<SmartLink href={`https://youtu.be/${ID}`}>v</SmartLink>);
    fireEvent.click(screen.getByRole('link', { name: 'v' }));
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.example', data: JSON.stringify({ event: 'onError', info: 150 }) }));
    });
    expect(document.querySelector('iframe')).not.toBeNull();
  });

  it('YouTube links in Markdown (board posts, chat) open inside too', () => {
    render(<Markdown>{`צפו [בסרטון](https://www.youtube.com/watch?v=${ID}) לפני השיעור`}</Markdown>);
    fireEvent.click(screen.getByRole('link', { name: 'בסרטון' }));
    expect(document.querySelector('iframe')).not.toBeNull();
    expect(screen.getByRole('dialog', { name: 'בסרטון' })).toBeTruthy();
  });
});
