import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import JSZip from 'jszip';

const api = vi.hoisted(() => ({ importVersion: vi.fn() }));
vi.mock('../lessonsApi', () => api);
import UploadPanel from '../UploadPanel';

const COURSE = { id: 'c1', title: 'מתמטיקה', topics: [{ id: '11111111-1111-1111-1111-111111111111', parent_id: null, title: 'נושא' }] };
const lesson = (id, title) => `<!doctype html><html><head><title>${title}</title><script type="application/json" id="hevanti-manifest">${JSON.stringify({ lessonId: id, title, topicIds: [COURSE.topics[0].id] })}</script></head><body><p>${title}</p></body></html>`;

beforeEach(() => { api.importVersion.mockReset(); api.importVersion.mockResolvedValue({ data: { ok: true, lesson_id: 'x', version_no: 1 }, error: null }); });

describe('UploadPanel: one ZIP with many lesson HTML files', () => {
  it('shows a card per lesson (with the ZIP name) and saves them all in one action', async () => {
    const zip = new JSZip();
    zip.file('a.html', lesson('bundle-a', 'שיעורון א'));
    zip.file('b.html', lesson('bundle-b', 'שיעורון ב'));
    zip.file('c.html', lesson('bundle-c', 'שיעורון ג'));
    const f = new File([await zip.generateAsync({ type: 'uint8array' })], 'כל-השיעורונים.zip');
    const { container } = render(<MemoryRouter><UploadPanel courses={[COURSE]} lessons={[]} /></MemoryRouter>);
    fireEvent.change(container.querySelector('#lesson-files'), { target: { files: [f] } });
    await waitFor(() => expect(screen.getByText('שיעורון ג')).toBeTruthy());
    expect(screen.getByText('שיעורון א')).toBeTruthy();
    expect(screen.getAllByText(/כל-השיעורונים\.zip · /)).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /שמירת כל המוכנים \(3\)/ }));
    await waitFor(() => expect(api.importVersion).toHaveBeenCalledTimes(3));
    expect(api.importVersion.mock.calls.map((c) => c[0].key)).toEqual(['bundle-a', 'bundle-b', 'bundle-c']);
  });
});
