import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.mock('../demoMode', async (orig) => ({ ...(await orig()), demoPersona: () => 'teacher' }));
let demoFetch; let demoImageUrl;
beforeAll(async () => {
  globalThis.URL.createObjectURL = () => 'blob:demo'; // jsdom's version cannot read a Node Blob
  ({ demoFetch, demoImageUrl } = await import('../demoFetch'));
});
const rpc = (name, body) => demoFetch(`https://demo.invalid/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());

describe('demo backend: question images', () => {
  it('ships pictures for the CS and math demo assignments', async () => {
    const rows = await demoFetch('https://demo.invalid/rest/v1/assignment_question_images?assignment_question_id=eq.a7q1').then((r) => r.json());
    expect(rows).toHaveLength(1);
    expect(rows[0].alt_text).toMatch(/מערך/);
    expect(demoImageUrl(rows[0].path)).toMatch(/^data:image\/svg\+xml/);
  });

  it('upload → add → replace at a place → remove, like the real functions', async () => {
    const up = async (p) => { await demoFetch(`https://demo.invalid/storage/v1/object/question-images/${p}`, { method: 'POST', body: new Blob(['x'], { type: 'image/png' }) }); };
    expect(await rpc('add_question_image', { p_question_id: 'qz', p_path: 'me/qz/none.png' })).toEqual({ ok: false, reason: 'not_uploaded' });
    await up('me/qz/1.png'); await up('me/qz/2.png'); await up('me/qz/3.png');
    expect((await rpc('add_question_image', { p_question_id: 'qz', p_path: 'me/qz/1.png', p_alt: 'a' })).position).toBe(0);
    expect((await rpc('add_question_image', { p_question_id: 'qz', p_path: 'me/qz/2.png', p_alt: 'c' })).position).toBe(1);
    expect((await rpc('add_question_image', { p_question_id: 'qz', p_path: 'me/qz/3.png', p_alt: 'b', p_position: 1 })).position).toBe(1);
    const list = await demoFetch('https://demo.invalid/rest/v1/question_images?question_id=eq.qz&order=position.asc').then((r) => r.json());
    expect(list.map((x) => x.alt_text).join('')).toBe('abc');
    const r = await rpc('remove_question_image', { p_id: list[0].id });
    expect(r).toEqual(expect.objectContaining({ ok: true, deletable: true }));
    const after = await demoFetch('https://demo.invalid/rest/v1/question_images?question_id=eq.qz&order=position.asc').then((x) => x.json());
    expect(after.map((x) => `${x.position}${x.alt_text}`)).toEqual(['0b', '1c']);
  });

  it('a new question gets an id from save', async () => {
    expect(typeof await rpc('save_question', { p: { id: null } })).toBe('string');
  });
});
