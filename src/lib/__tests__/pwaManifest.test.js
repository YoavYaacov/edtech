// @vitest-environment node
// Guards the "installed app opens without an address bar" behaviour on Android:
// Chrome installs a standalone app only when index.html links a valid manifest
// with display: standalone and 192/512 PNG icons that really exist in public/.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const manifest = JSON.parse(read('public/manifest.webmanifest'));

function pngSize(p) {
  const b = readFileSync(resolve(root, 'public', p.replace(/^\//, '')));
  expect(b.subarray(1, 4).toString()).toBe('PNG');
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
}

describe('web app manifest', () => {
  it('is linked from index.html', () => {
    expect(read('index.html')).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest"/);
  });

  it('opens without an address bar on iPhone, iPad and Mac too (Add to Home Screen / Add to Dock)', () => {
    const html = read('index.html');
    expect(html).toMatch(/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png"/);
    expect(html).toMatch(/<meta name="apple-mobile-web-app-capable" content="yes"/);
    expect(html).toMatch(/<meta name="apple-mobile-web-app-title" content="הבנתי"/);
    expect(pngSize('/apple-touch-icon.png')).toBe('180x180');
  });

  it('opens as a standalone app over the whole site', () => {
    expect(manifest.display).toBe('standalone');
    expect(manifest.id).toBe('/');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
  });

  it('has existing 192 and 512 icons, including a maskable one', () => {
    for (const icon of manifest.icons) {
      expect(existsSync(resolve(root, 'public', icon.src.replace(/^\//, '')))).toBe(true);
      expect(pngSize(icon.src)).toBe(icon.sizes);
    }
    const sizes = manifest.icons.filter((i) => (i.purpose || 'any').includes('any')).map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  it('is served before the SPA rewrite with the manifest content type', () => {
    const v = JSON.parse(read('vercel.json'));
    const h = v.headers.find((x) => x.source === '/manifest.webmanifest');
    expect(h.headers).toEqual(expect.arrayContaining([{ key: 'Content-Type', value: 'application/manifest+json' }]));
  });
});
