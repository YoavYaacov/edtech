import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.mock('../demoMode', async (orig) => ({ ...(await orig()), demoPersona: () => 'teacher' }));
let demoFetch;
beforeAll(async () => { ({ demoFetch } = await import('../demoFetch')); });
const OBJ = { accept: 'application/vnd.pgrst.object+json' };
const get = (path, headers = {}) => demoFetch(`https://demo.invalid/rest/v1/${path}`, { headers });

describe('demo backend: new assignments open (the page after "create" was "not found")', () => {
  it('a created assignment gets an id and can be read back', async () => {
    const res = await demoFetch('https://demo.invalid/rest/v1/assignments?select=id', {
      method: 'POST', headers: OBJ, body: JSON.stringify({ owner_id: 'u', course_id: 'c1', title: 'בדיקה', due_at: null }),
    });
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.id).toMatch(/^a/);
    const row = await get(`assignments?id=eq.${created.id}`, OBJ).then((r) => r.json());
    expect(row).toEqual(expect.objectContaining({ id: created.id, title: 'בדיקה', status: 'draft', course_id: 'c1' }));
  });

  it('a clone to another language opens too', async () => {
    const out = await demoFetch('https://demo.invalid/rest/v1/rpc/clone_assignment_to_language', {
      method: 'POST', body: JSON.stringify({ p_source_id: 'a2', p_target_language: 'python', p_title: null }),
    }).then((r) => r.json());
    expect(out.ok).toBe(true);
    const row = await get(`assignments?id=eq.${out.assignment_id}`, OBJ).then((r) => r.json());
    expect(row).toEqual(expect.objectContaining({ title: 'לולאות ומערכים', programming_language: 'python', status: 'draft' }));
  });
});
