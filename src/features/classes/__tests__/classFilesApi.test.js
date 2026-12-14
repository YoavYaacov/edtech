import { beforeEach, describe, expect, it, vi } from 'vitest';

const sb = vi.hoisted(() => {
  const bucket = { upload: vi.fn(), remove: vi.fn(), createSignedUrl: vi.fn() };
  return { bucket, client: { auth: { getUser: vi.fn() }, rpc: vi.fn(), storage: { from: vi.fn(() => bucket) } } };
});
vi.mock('../../../lib/supabaseClient', () => ({ supabase: sb.client }));
vi.mock('../../../demo/demoMode', () => ({ isDemoActive: () => false }));
import { removeClassFile, uploadClassFile } from '../classFilesApi';

const file = new File([new Uint8Array(10)], 'דף.pdf', { type: 'application/pdf' });
beforeEach(() => {
  vi.clearAllMocks();
  sb.client.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  sb.bucket.upload.mockResolvedValue({ data: {}, error: null });
  sb.bucket.remove.mockResolvedValue({ data: [], error: null });
});

describe('classFilesApi', () => {
  it('uploads under <class>/<me>/<uuid>.<ext> and registers with the name as title', async () => {
    sb.client.rpc.mockResolvedValue({ data: { ok: true, id: 'f1' }, error: null });
    const r = await uploadClassFile('k1', file);
    const path = sb.bucket.upload.mock.calls[0][0];
    expect(path).toMatch(/^k1\/u1\/[0-9a-f-]{36}\.pdf$/);
    expect(sb.bucket.upload.mock.calls[0][2]).toEqual({ contentType: 'application/pdf', upsert: false });
    expect(sb.client.rpc).toHaveBeenCalledWith('add_class_file', { p_class_id: 'k1', p_path: path, p_title: 'דף' });
    expect(r.data.ok).toBe(true);
    expect(sb.bucket.remove).not.toHaveBeenCalled();
  });
  it('removes the uploaded object when the server refuses it', async () => {
    sb.client.rpc.mockResolvedValue({ data: { ok: false, reason: 'limit' }, error: null });
    const r = await uploadClassFile('k1', file);
    expect(r.data.reason).toBe('limit');
    expect(sb.bucket.remove).toHaveBeenCalledWith([sb.bucket.upload.mock.calls[0][0]]);
  });
  it('refuses a wrong type without uploading', async () => {
    const r = await uploadClassFile('k1', new File(['x'], 'a.zip', { type: 'application/zip' }));
    expect(r.data).toEqual({ ok: false, reason: 'bad_type' });
    expect(sb.bucket.upload).not.toHaveBeenCalled();
  });
  it('remove: row first, then the stored object', async () => {
    sb.client.rpc.mockResolvedValue({ data: { ok: true, path: 'k1/u1/x.pdf' }, error: null });
    await removeClassFile('f1');
    expect(sb.client.rpc).toHaveBeenCalledWith('remove_class_file', { p_id: 'f1' });
    expect(sb.bucket.remove).toHaveBeenCalledWith(['k1/u1/x.pdf']);
  });
});
