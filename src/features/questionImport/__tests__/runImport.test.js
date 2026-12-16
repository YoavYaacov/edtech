import { describe, it, expect, vi, beforeEach } from 'vitest';

const st = vi.hoisted(() => ({ made: new Map(), fail: new Set(), starts: 0, finished: 0 }));
vi.mock('../importApi', () => ({
  currentUserId: vi.fn(async () => 'teacher-1'),
  startBatch: vi.fn(async () => { st.starts += 1; return { data: { ok: true, status: 'importing' }, error: null }; }),
  importItem: vi.fn(async (b, sha, ref) => {
    if (st.fail.has(ref)) return { data: null, error: { message: 'Failed to fetch' } };
    const k = `${b}:${sha}:${ref}`; const existing = st.made.has(k); if (!existing) st.made.set(k, `q-${ref}`);
    return { data: { ok: true, question_id: st.made.get(k), existing, part_ids: [], images: 0, part_images: [] }, error: null };
  }),
  finishBatch: vi.fn(async () => { st.finished += 1; return { data: { ok: true }, error: null }; }),
}));
import { runImport } from '../runImport';

const item = (ref) => ({ key: ref, fileName: 'f.json', sha256: 'a'.repeat(64), ref, title: ref, payload: { question: { title: ref }, parts: [] }, images: [], partImages: [] });

beforeEach(() => { st.made = new Map(); st.fail = new Set(); st.starts = 0; st.finished = 0; });

describe('runImport', () => {
  it('a failed question leaves the batch open, and a retry with the same batch creates nothing twice', async () => {
    st.fail.add('q2');
    const items = ['q1', 'q2', 'q3'].map(item);
    const first = await runImport({ batchId: 'b1', label: 'x', files: [], items });
    expect(first.ok).toBe(false);
    expect(first.failed.map((f) => f.key)).toEqual(['q2']);
    expect(first.failed[0].message).toBe('אין חיבור לשרת');
    expect(st.finished).toBe(0);
    st.fail.clear();
    const again = await runImport({ batchId: 'b1', label: 'x', files: [], items });
    expect(again.ok).toBe(true);
    expect(again.done.filter((d) => d.existing).map((d) => d.key)).toEqual(['q1', 'q3']);
    expect(st.made.size).toBe(3);
    expect(st.finished).toBe(1);
  });
});
