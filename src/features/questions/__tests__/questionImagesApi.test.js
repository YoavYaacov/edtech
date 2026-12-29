import { describe, it, expect, vi, beforeEach } from 'vitest';

const log = vi.hoisted(() => []);
const rpcResult = vi.hoisted(() => ({ add: { ok: true, id: 'n', position: 0 }, remove: { ok: true, path: 'u/q/old.png', deletable: true } }));
vi.mock('../../../lib/supabaseClient', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
    rpc: vi.fn(async (name, args) => { log.push([name, args]); return { data: /^add_/.test(name) ? rpcResult.add : /^remove_/.test(name) ? rpcResult.remove : { ok: true }, error: null }; }),
    storage: { from: () => ({
      upload: vi.fn(async (path) => { log.push(['upload', path]); return { data: {}, error: null }; }),
      remove: vi.fn(async (paths) => { log.push(['remove-file', paths]); return { data: [], error: null }; }),
    }) },
  },
}));
import { applyImageChanges, addQuestionImage } from '../questionImagesApi';

beforeEach(() => { log.length = 0; rpcResult.add = { ok: true, id: 'n', position: 0 }; rpcResult.remove = { ok: true, path: 'u/q/old.png', deletable: true }; });
const blob = new Blob(['x'], { type: 'image/png' });

describe('applyImageChanges', () => {
  it('removes first, then updates changed descriptions, then inserts new images at their place', async () => {
    const items = [
      { key: 'a', id: 'a', alt_text: 'A2' },
      { key: 'n', blob, type: 'image/png', width: 1, height: 1, alt_text: 'N' },
      { key: 'b', id: 'b', alt_text: 'B' },
      { key: 'c', id: 'c', alt_text: 'C', removed: true },
    ];
    const r = await applyImageChanges('q', items, { a: 'A', b: 'B', c: 'C' });
    expect(r.failed).toBe(0);
    const names = log.map((x) => x[0]);
    expect(names).toEqual(['remove_question_image', 'remove-file', 'update_question_image', 'upload', 'add_question_image']);
    expect(log[2][1]).toEqual({ p_id: 'a', p_alt: 'A2' });
    expect(log[3][1]).toMatch(/^u\/q\/[0-9a-f-]{36}\.png$/);
    expect(log[4][1]).toEqual(expect.objectContaining({ p_question_id: 'q', p_alt: 'N', p_position: 1 }));
  });

  it('keeps a removed file that a published assignment still shows', async () => {
    rpcResult.remove = { ok: true, path: 'u/q/old.png', deletable: false };
    await applyImageChanges('q', [{ key: 'c', id: 'c', removed: true }]);
    expect(log.map((x) => x[0])).toEqual(['remove_question_image']);
  });

  it('a refused registration removes the uploaded file and counts as failed', async () => {
    rpcResult.add = { ok: false, reason: 'limit' };
    const r = await addQuestionImage('u', 'q', { blob, type: 'image/png' });
    expect(r.error.reason).toBe('limit');
    expect(log.map((x) => x[0])).toEqual(['upload', 'add_question_image', 'remove-file']);
  });

  it('solution images (M19) go through their own calls, for the question and for a part', async () => {
    const items = [{ key: 'x', id: 'x', alt_text: 'X2' }, { key: 'n', blob, type: 'image/png', alt_text: 'גרף' }, { key: 'r', id: 'r', removed: true }];
    await applyImageChanges('q', items, { x: 'X' }, null, 'solution');
    expect(log.map((x) => x[0])).toEqual(['remove_solution_image', 'remove-file', 'update_solution_image', 'upload', 'add_solution_image']);
    expect(log[4][1]).toEqual(expect.objectContaining({ p_question_id: 'q', p_part_id: null, p_alt: 'גרף', p_position: 1 }));
    log.length = 0;
    await applyImageChanges('q', [{ key: 'n', blob, type: 'image/png', alt_text: '' }], {}, 'p1', 'solution');
    expect(log.map((x) => x[0])).toEqual(['upload', 'add_solution_image']);
    expect(log[1][1]).toEqual(expect.objectContaining({ p_question_id: 'q', p_part_id: 'p1' }));
  });
});
