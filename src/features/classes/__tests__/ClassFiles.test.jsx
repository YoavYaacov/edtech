import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { checkFile, formatSize, kindOf } from '../classFilesApi';

const ok = (data) => Promise.resolve({ data, error: null });
const api = vi.hoisted(() => ({ listClassFiles: vi.fn(), uploadClassFile: vi.fn(), renameClassFile: vi.fn(), removeClassFile: vi.fn(), openClassFile: vi.fn(), signedFileUrl: vi.fn() }));
vi.mock('../classFilesApi', async (orig) => ({ ...(await orig()), ...api }));
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

import ClassFiles from '../ClassFiles';

const pdf = (name = 'נוסחאות.pdf', size = 1000, type = 'application/pdf') => new File([new Uint8Array(size)], name, { type });
const rows = [{ id: 'f1', title: 'נוסחאות', path: 'k1/u/x.pdf', mime_type: 'application/pdf', size_bytes: 248000, created_at: '2026-12-11T09:00:00Z' }];
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.listClassFiles.mockReturnValue(ok(rows));
  api.uploadClassFile.mockReturnValue(ok({ ok: true, id: 'f2' }));
  api.renameClassFile.mockReturnValue(ok({ ok: true }));
  api.removeClassFile.mockReturnValue(ok({ ok: true, path: 'k1/u/x.pdf' }));
  api.openClassFile.mockReturnValue(Promise.resolve({ error: null }));
});

describe('file helpers', () => {
  it('accepts the agreed types up to 20MB and takes the title from the name', () => {
    expect(checkFile(pdf('דף.pdf'))).toEqual({ type: 'application/pdf', ext: 'pdf', title: 'דף' });
    expect(checkFile(pdf('a.docx', 10, '')).ext).toBe('docx'); // empty type: by extension
    expect(checkFile(pdf('a.zip', 10, 'application/zip')).reason).toBe('bad_type');
    expect(checkFile({ name: 'big.pdf', type: 'application/pdf', size: 21 * 1024 * 1024 }).reason).toBe('too_big');
    expect(checkFile(pdf('a.pdf', 0)).reason).toBe('empty');
  });
  it('size and kind', () => {
    expect(formatSize(248000)).toBe('242 KB');
    expect(formatSize(3 * 1024 * 1024)).toBe('3 MB');
    expect(kindOf('image/png')).toBe('image');
    expect(kindOf('application/vnd.ms-excel')).toBe('sheet');
  });
});

describe('ClassFiles', () => {
  it('student: a PDF opens in the preview inside the app, other files in a new tab; cannot upload or edit', async () => {
    api.listClassFiles.mockReturnValue(ok([...rows, { id: 'f9', title: 'סיכום', path: 'k1/u/y.docx', mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size_bytes: 9000, created_at: '2026-12-12T09:00:00Z' }]));
    api.signedFileUrl.mockReturnValue(Promise.resolve({ data: null, error: { message: 'offline' } }));
    render(<ClassFiles classId="k1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'נוסחאות' }));
    expect(api.openClassFile).not.toHaveBeenCalled();
    expect(await screen.findByText('לא הצלחנו להציג את הקובץ כאן.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'פתיחה בכרטיסייה חדשה', hidden: true })[0]);
    expect(api.openClassFile).toHaveBeenCalledWith('k1/u/x.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'סגירה', hidden: true }));
    expect(screen.queryByText('לא הצלחנו להציג את הקובץ כאן.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'סיכום' }));
    expect(api.openClassFile).toHaveBeenCalledWith('k1/u/y.docx');
    expect(screen.queryByRole('button', { name: 'העלאת קבצים' })).toBeNull();
    expect(screen.queryByRole('button', { name: /פעולות על/ })).toBeNull();
  });

  it('teacher uploads the good files and lists the refused ones', async () => {
    render(<ClassFiles classId="k1" isTeacher />);
    await screen.findByRole('button', { name: 'העלאת קבצים' });
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [pdf('ok.pdf'), pdf('virus.exe', 10, 'application/x-msdownload')] } });
    await waitFor(() => expect(api.uploadClassFile).toHaveBeenCalledTimes(1));
    expect(api.uploadClassFile.mock.calls[0][0]).toBe('k1');
    expect(await screen.findByText(/virus\.exe: סוג קובץ שלא נתמך/)).toBeTruthy();
    await waitFor(() => expect(api.listClassFiles).toHaveBeenCalledTimes(2));
  });

  it('files picked by the card shortcut are uploaded once the list is in', async () => {
    const f = pdf('דף עבודה.pdf');
    render(<ClassFiles classId="k1" isTeacher initialFiles={[f]} />);
    await waitFor(() => expect(api.uploadClassFile).toHaveBeenCalledTimes(1));
    expect(api.uploadClassFile).toHaveBeenCalledWith('k1', f);
    await waitFor(() => expect(api.listClassFiles).toHaveBeenCalledTimes(2));
  });
  it('a student never uploads, even with files handed in', async () => {
    render(<ClassFiles classId="k1" initialFiles={[pdf()]} />);
    await screen.findByText('נוסחאות');
    expect(api.uploadClassFile).not.toHaveBeenCalled();
  });
  it('teacher can drop files on the list', async () => {
    const { container } = render(<ClassFiles classId="k1" isTeacher />);
    await screen.findByRole('button', { name: 'נוסחאות' });
    fireEvent.drop(container.firstChild, { dataTransfer: { files: [pdf('dropped.pdf')], types: ['Files'] } });
    await waitFor(() => expect(api.uploadClassFile).toHaveBeenCalled());
  });

  it('teacher renames and deletes', async () => {
    render(<ClassFiles classId="k1" isTeacher />);
    fireEvent.click(await screen.findByRole('button', { name: 'פעולות על נוסחאות' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'שינוי שם' }));
    fireEvent.change(screen.getByLabelText('שם הקובץ'), { target: { value: 'נוסחאות לבגרות' } });
    fireEvent.click(screen.getByRole('button', { name: 'שמירת השם' }));
    await waitFor(() => expect(api.renameClassFile).toHaveBeenCalledWith('f1', 'נוסחאות לבגרות'));
    fireEvent.click(await screen.findByRole('button', { name: 'פעולות על נוסחאות' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'מחיקת הקובץ' }));
    fireEvent.click(await screen.findByRole('button', { name: 'מחיקת הקובץ' }));
    await waitFor(() => expect(api.removeClassFile).toHaveBeenCalledWith('f1'));
  });
});
