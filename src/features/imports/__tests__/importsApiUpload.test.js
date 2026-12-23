import { beforeEach, describe, expect, it, vi } from 'vitest';

const sb = vi.hoisted(() => {
  const bucket = { upload: vi.fn() };
  return { bucket, client: { storage: { from: vi.fn(() => bucket) } } };
});
vi.mock('../../../lib/supabaseClient', () => ({ supabase: sb.client }));
import { uploadSource } from '../importsApi';

beforeEach(() => { vi.clearAllMocks(); sb.bucket.upload.mockResolvedValue({ data: {}, error: null }); });

describe('uploadSource', () => {
  it('sends a PDF with the PDF type as is', async () => {
    const f = new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' });
    await uploadSource('u/i/source.pdf', f);
    expect(sb.bucket.upload.mock.calls[0][1]).toBe(f);
  });
  it('re-wraps a PDF with an empty or generic type so Storage records application/pdf', async () => {
    for (const type of ['', 'application/octet-stream']) {
      sb.bucket.upload.mockClear();
      const f = new File(['%PDF-1.4'], 'נוסחאון', { type });
      await uploadSource('u/i/source.pdf', f);
      const sent = sb.bucket.upload.mock.calls[0][1];
      expect(sent.type).toBe('application/pdf');
      expect(sent.size).toBe(f.size);
    }
  });
});
