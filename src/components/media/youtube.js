// Recognises a link to one YouTube video (or playlist) and builds the privacy-friendly embed address for it.
// Accepted: youtube.com/watch?v=ID (www, m., music.), youtu.be/ID, /shorts/ID, /live/ID, /embed/ID, /v/ID,
// youtube-nocookie.com/embed/ID, with an optional start time (t=90, t=1m30s, start=90, #t=…) and playlist (list=…).
// Anything else (a channel, a search, another site) returns null and keeps opening outside the app.

const ID = /^[A-Za-z0-9_-]{11}$/;
const LIST = /^[A-Za-z0-9_-]{10,64}$/;
const HOSTS = /^(?:www\.|m\.|music\.)?youtube\.com$|^(?:www\.)?youtube-nocookie\.com$/;
export const EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

// "90" | "90s" | "1m30s" | "1h2m3s" → seconds (0 when it can't be read)
export function parseStart(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m || !(m[1] || m[2] || m[3])) return 0;
  return (Number(m[1] ?? 0) * 3600) + (Number(m[2] ?? 0) * 60) + Number(m[3] ?? 0);
}

// url → { id, list, start, vertical, watchUrl } or null
export function parseYouTube(url) {
  let u;
  try { u = new URL(String(url ?? '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);
  let id = null; let vertical = false;
  if (host === 'youtu.be' || host === 'www.youtu.be') id = parts[0] ?? null;
  else if (HOSTS.test(host)) {
    if (parts[0] === 'watch') id = u.searchParams.get('v');
    else if (['shorts', 'live', 'embed', 'v', 'e'].includes(parts[0])) { id = parts[1] ?? null; vertical = parts[0] === 'shorts'; }
  } else return null;
  const listRaw = u.searchParams.get('list');
  const list = listRaw && LIST.test(listRaw) ? listRaw : null;
  if (id && !ID.test(id)) id = null;
  if (id === 'videoseries') id = null;
  if (!id && !(list && (parts[0] === 'playlist' || parts[1] === 'videoseries'))) return null;
  const hashT = new URLSearchParams(u.hash.replace(/^#/, '')).get('t');
  const start = parseStart(u.searchParams.get('t') ?? u.searchParams.get('start') ?? hashT);
  const watch = new URL(id ? 'https://www.youtube.com/watch' : 'https://www.youtube.com/playlist');
  if (id) watch.searchParams.set('v', id);
  if (list) watch.searchParams.set('list', list);
  if (start) watch.searchParams.set('t', `${start}s`);
  return { id, list, start, vertical, watchUrl: watch.toString() };
}

// the iframe address: youtube-nocookie, autoplay after the tap, inline on iPhone, no "more videos" from other channels
export function embedUrl(video, origin = typeof window !== 'undefined' ? window.location.origin : '') {
  const e = new URL(video.id ? `${EMBED_ORIGIN}/embed/${video.id}` : `${EMBED_ORIGIN}/embed/videoseries`);
  const p = e.searchParams;
  p.set('autoplay', '1'); p.set('playsinline', '1'); p.set('rel', '0'); p.set('hl', 'he');
  if (video.list) p.set('list', video.list);
  if (video.start) p.set('start', String(video.start));
  // lets the player tell us (postMessage) when a video can't be played here, e.g. the owner blocked embedding
  p.set('enablejsapi', '1');
  if (origin) p.set('origin', origin);
  return e.toString();
}

// YouTube player error codes that mean "this video can't play inside another site"
export const EMBED_BLOCKED = new Set([100, 101, 150, 152, 153]);
