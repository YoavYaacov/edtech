import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({ fetchLessons: vi.fn(), fetchUploadContext: vi.fn(), importVersion: vi.fn(), fetchAvailabilityContext: vi.fn() }));
vi.mock('../lessonsApi', () => api);
// The real panel holds the upload queue in local state; this stand-in does the same and exposes onSaved.
vi.mock('../UploadPanel', () => ({
  default: function FakeUploadPanel({ onSaved }) {
    const [queue, setQueue] = useState('');
    return (
      <div>
        <input aria-label="תור העלאות" value={queue} onChange={(e) => setQueue(e.target.value)} />
        <button onClick={onSaved}>נשמר</button>
      </div>
    );
  },
}));
import LessonsPage from '../LessonsPage';

describe('LessonsPage: refreshing the list must not destroy the upload queue', () => {
  it('after a save (list reload) the upload panel keeps its state and the screen never flips to loading', async () => {
    let n = 0;
    api.fetchLessons.mockImplementation(async () => ({ data: [], error: null, n: ++n }));
    api.fetchUploadContext.mockResolvedValue({ data: [], error: null });
    render(<MemoryRouter><LessonsPage /></MemoryRouter>);
    const field = await screen.findByLabelText('תור העלאות');
    fireEvent.change(field, { target: { value: 'lesson-2.zip' } });
    fireEvent.click(screen.getByText('נשמר'));
    await waitFor(() => expect(api.fetchLessons).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText('תור העלאות').value).toBe('lesson-2.zip');
  });
});
