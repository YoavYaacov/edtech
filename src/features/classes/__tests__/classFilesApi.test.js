import { beforeEach, describe, expect, it, vi } from 'vitest';

const sb = vi.hoisted(() => {
  const bucket = { upload: vi.fn(), remove: vi.fn(), createSignedUrl: vi.fn() };
  return { bucket, client: { auth: { getUser: vi.fn() }, rpc: vi.fn(), storage: { from: vi.fn(() => bucket) } } };
});
vi.mock('../../../lib/supabaseClient', () => ({ supabase: sb.client }));
vi.mock('../../../demo/demoMode', () => ({ isDemoActive: () => false }));
import { detectFile, removeClassFile, sniffBytes, uploadClassFile } from '../classFilesApi';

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
    expect(sb.bucket.upload.mock.calls[0][1]).toBe(file); // a file with the right type is sent as is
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

const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
describe('reading the type from the file itself', () => {
  it('recognises the allowed kinds by their first bytes', () => {
    expect(sniffBytes(bytes('%PDF-1.7\n'))).toBe('application/pdf');
    expect(sniffBytes(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffBytes(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffBytes(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBe('image/webp');
    expect(sniffBytes(bytes('PK', [3, 4], '[Content_Types].xml', 'word/document.xml'))).toMatch(/wordprocessingml/);
    expect(sniffBytes(bytes('PK', [3, 4], '[Content_Types].xml', 'ppt/slides/slide1.xml'))).toMatch(/presentationml/);
    expect(sniffBytes(bytes('PK', [3, 4], '[Content_Types].xml', 'xl/workbook.xml'))).toMatch(/spreadsheetml/);
  });
  it('refuses everything else', () => {
    expect(sniffBytes(bytes('MZ', [0x90, 0]))).toBeNull(); // .exe
    expect(sniffBytes(bytes('PK', [3, 4], 'payload.js'))).toBeNull(); // plain zip
    expect(sniffBytes(bytes('<html><script>'))).toBeNull();
    expect(sniffBytes(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBeNull(); // old Office: not guessed
    expect(sniffBytes(new Uint8Array(0))).toBeNull();
  });
  it('a PDF from Drive with no extension and a generic type is accepted as PDF', async () => {
    for (const type of ['', 'application/octet-stream']) {
      const f = new File([bytes('%PDF-1.4\n%âãÏÓ\n')], 'נוסחאון 5 יחל', { type });
      expect(await detectFile(f)).toEqual({ type: 'application/pdf', ext: 'pdf', title: 'נוסחאון 5 יחל' });
    }
  });
  it('a file with no extension that is not an allowed kind stays refused', async () => {
    const f = new File([bytes('MZ', [0x90, 0])], 'setup', { type: 'application/octet-stream' });
    expect(await detectFile(f)).toEqual({ reason: 'bad_type' });
  });
  it('uploads such a PDF as .pdf with the PDF type', async () => {
    sb.client.rpc.mockResolvedValue({ data: { ok: true, id: 'f1' }, error: null });
    const f = new File([bytes('%PDF-1.4\n')], 'נוסחאון 5 יחל', { type: '' });
    await uploadClassFile('k1', f);
    expect(sb.bucket.upload.mock.calls[0][0]).toMatch(/\.pdf$/);
    expect(sb.bucket.upload.mock.calls[0][2]).toEqual({ contentType: 'application/pdf', upsert: false });
    expect(sb.client.rpc.mock.calls[0][1].p_title).toBe('נוסחאון 5 יחל');
    // Storage reads the type from the file part itself, so the body must carry the PDF type
    const sent = sb.bucket.upload.mock.calls[0][1];
    expect(sent.type).toBe('application/pdf');
    expect(sent.size).toBe(f.size);
  });
  it('a PDF type in other casing or with parameters is sent with the exact PDF type', async () => {
    sb.client.rpc.mockResolvedValue({ data: { ok: true, id: 'f1' }, error: null });
    for (const type of ['application/PDF', 'application/pdf; name=x']) {
      sb.bucket.upload.mockClear();
      const f = new File([bytes('%PDF-1.4\n')], 'נוסחאון', { type });
      expect((await detectFile(f)).type).toBe('application/pdf');
      await uploadClassFile('k1', f);
      expect(sb.bucket.upload.mock.calls[0][1].type).toBe('application/pdf');
    }
  });
});
