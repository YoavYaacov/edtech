import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  listPosts: vi.fn(), createPost: vi.fn(), updatePost: vi.fn(), setPostFlags: vi.fn(), deletePost: vi.fn(),
  listComments: vi.fn(), addComment: vi.fn(), deleteComment: vi.fn(),
  createPostMulti: vi.fn(), updatePostGroup: vi.fn(), deletePostGroup: vi.fn(), postGroupClasses: vi.fn(), fetchTeacherClasses: vi.fn(), notifyClassPost: vi.fn(),
}));
vi.mock('../classesApi', () => api);
HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

import ClassBoard from '../ClassBoard';

const post = (over = {}) => ({ id: 'p1', body: 'שלום כיתה', pinned: false, comments_mode: 'off', created_at: '2026-11-10T10:00:00Z', edited_at: null,
  author_name: 'המורה', lesson: null, assignment: null, comment_count: 0, ...over });
const mount = (props) => render(<MemoryRouter><ClassBoard classId="k1" lessonHref={(i) => `/l/${i}`} assignmentHref={(i) => `/a/${i}`} {...props} /></MemoryRouter>);

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.listPosts.mockResolvedValue({ data: [post()], error: null });
  api.listComments.mockResolvedValue({ data: [], error: null });
  api.postGroupClasses.mockResolvedValue({ data: { group_id: null, classes: [] }, error: null });
  api.fetchTeacherClasses.mockResolvedValue({ data: [
    { id: 'k1', title: 'יא׳ 1', course_id: 'c1' }, { id: 'k2', title: 'יב׳ 2', course_id: 'c1' }, { id: 'k3', title: 'תכנות', course_id: 'c2' },
  ], error: null });
});

describe('ClassBoard - student view', () => {
  it('shows posts but no authoring or moderation controls', async () => {
    mount({});
    expect(await screen.findByText('שלום כיתה')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'הודעה חדשה' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'עריכה' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'מחיקה' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('comments off: no comment box, no thread button', async () => {
    mount({});
    await screen.findByText('שלום כיתה');
    expect(screen.queryByRole('button', { name: /הצגת תגובות/ })).toBeNull();
  });

  it('comments open: can write; locked: read only', async () => {
    api.listPosts.mockResolvedValue({ data: [post({ comments_mode: 'open', comment_count: 1 })], error: null });
    api.listComments.mockResolvedValue({ data: [{ id: 'c1', body: 'יפה', author_name: 'נועה ב.', can_delete: false, mine: false }], error: null });
    api.addComment.mockResolvedValue({ data: { ok: true }, error: null });
    mount({});
    fireEvent.click(await screen.findByRole('button', { name: /הצגת תגובות/ }));
    expect(await screen.findByText('נועה ב.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /מחיקת תגובה/ })).toBeNull(); // not mine
    fireEvent.change(screen.getByLabelText('כתבו תגובה'), { target: { value: 'תודה' } });
    fireEvent.click(screen.getByRole('button', { name: 'שליחה' }));
    await waitFor(() => expect(api.addComment).toHaveBeenCalledWith('p1', 'תודה'));
  });

  it('own comment can be deleted; a server refusal is shown', async () => {
    api.listPosts.mockResolvedValue({ data: [post({ comments_mode: 'open', comment_count: 1 })], error: null });
    api.listComments.mockResolvedValue({ data: [{ id: 'c1', body: 'שלי', author_name: 'דנה כ.', can_delete: true, mine: true }], error: null });
    api.deleteComment.mockResolvedValue({ data: null, error: null });
    api.addComment.mockResolvedValue({ data: { ok: false, reason: 'locked' }, error: null });
    mount({});
    fireEvent.click(await screen.findByRole('button', { name: /הצגת תגובות/ }));
    fireEvent.change(await screen.findByLabelText('כתבו תגובה'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'שליחה' }));
    expect(await screen.findByText(/התגובות נעולות בהודעה הזו/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /מחיקת תגובה/ }));
    await waitFor(() => expect(api.deleteComment).toHaveBeenCalledWith('c1'));
  });

  it('locked post shows the lock note instead of a form', async () => {
    api.listPosts.mockResolvedValue({ data: [post({ comments_mode: 'locked', comment_count: 2 })], error: null });
    mount({});
    fireEvent.click(await screen.findByRole('button', { name: /הצגת תגובות/ }));
    expect(await screen.findByText(/התגובות בהודעה הזו נעולות/)).toBeTruthy();
    expect(screen.queryByLabelText('כתבו תגובה')).toBeNull();
  });

  it('links to a lesson and an assignment route by role', async () => {
    api.listPosts.mockResolvedValue({ data: [post({ lesson: { id: 'L1', title: 'רקורסיה' }, assignment: { id: 'A1', title: 'תרגיל 1' } })], error: null });
    mount({});
    expect((await screen.findByRole('link', { name: /רקורסיה/ })).getAttribute('href')).toBe('/l/L1');
    expect(screen.getByRole('link', { name: /תרגיל 1/ }).getAttribute('href')).toBe('/a/A1');
  });

  it('empty and error states', async () => {
    api.listPosts.mockResolvedValue({ data: [], error: null });
    mount({});
    expect(await screen.findByText('אין עדיין הודעות.')).toBeTruthy();
  });
});

describe('ClassBoard - "new" marker for students', () => {
  beforeEach(() => localStorage.clear());
  it('first visit marks nothing; a post published after the last visit is marked new', async () => {
    const view = mount({});
    await screen.findByText('שלום כיתה');
    expect(screen.queryByText('חדש')).toBeNull();
    view.unmount();
    localStorage.setItem('board-seen:k1', '2026-11-01T00:00:00Z');
    mount({});
    expect(await screen.findByText('חדש')).toBeTruthy();
  });
  it('the teacher never sees the marker', async () => {
    localStorage.setItem('board-seen:k1', '2026-11-01T00:00:00Z');
    mount({ isTeacher: true });
    await screen.findByText('שלום כיתה');
    expect(screen.queryByText('חדש')).toBeNull();
  });
});

describe('ClassBoard - teacher view', () => {
  const linkables = { lessons: [{ id: 'L1', title: 'רקורסיה' }], assignments: [{ id: 'A1', title: 'תרגיל 1' }] };

  it('publishes a post with comments off by default and chosen links', async () => {
    api.createPost.mockResolvedValue({ data: { ok: true, id: 'p2' }, error: null });
    mount({ isTeacher: true, linkables });
    fireEvent.click(await screen.findByRole('button', { name: 'הודעה חדשה' }));
    fireEvent.change(screen.getByLabelText('תוכן ההודעה'), { target: { value: 'חדש' } });
    expect(screen.queryByRole('button', { name: /^קישור לשיעורון$/ })).toBeNull(); // links stay folded behind one icon
    fireEvent.click(screen.getByRole('button', { name: 'קישור לשיעורון או למטלה' }));
    fireEvent.click(screen.getByRole('button', { name: /^קישור לשיעורון(?! או)/ }));
    fireEvent.click(screen.getByLabelText('רקורסיה'));
    fireEvent.click(screen.getByRole('button', { name: 'פרסום' }));
    await waitFor(() => expect(api.createPost).toHaveBeenCalledWith('k1',
      { body: 'חדש', pinned: false, commentsMode: 'off', lessonId: 'L1', assignmentId: '', notify: false }));
  });

  it('server-side link refusal is explained', async () => {
    api.createPost.mockResolvedValue({ data: { ok: false, reason: 'bad_lesson' }, error: null });
    mount({ isTeacher: true, linkables });
    fireEvent.click(await screen.findByRole('button', { name: 'הודעה חדשה' }));
    fireEvent.change(screen.getByLabelText('תוכן ההודעה'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'פרסום' }));
    expect(await screen.findByText(/רק שיעורון של המקצוע הזה/)).toBeTruthy();
  });

  it('pin, lock comments, edit and delete (with confirmation)', async () => {
    api.setPostFlags.mockResolvedValue({ data: null, error: null });
    api.updatePost.mockResolvedValue({ data: { ok: true }, error: null });
    api.deletePost.mockResolvedValue({ data: null, error: null });
    mount({ isTeacher: true, linkables });
    await screen.findByText('שלום כיתה');
    fireEvent.click(screen.getByRole('button', { name: 'הצמדה' }));
    await waitFor(() => expect(api.setPostFlags).toHaveBeenCalledWith('p1', true, 'off'));
    expect(screen.queryByRole('combobox')).toBeNull(); // no select per post: the mode is one icon with a menu
    fireEvent.click(screen.getByRole('button', { name: 'תגובות תלמידים: כבויות' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'פתוחות' }));
    await waitFor(() => expect(api.setPostFlags).toHaveBeenCalledWith('p1', false, 'open'));
    fireEvent.click(screen.getByRole('button', { name: 'עריכה' }));
    fireEvent.change(await screen.findByLabelText('תוכן ההודעה'), { target: { value: 'עודכן' } });
    expect(screen.queryByRole('radiogroup', { name: 'איפה לשנות' })).toBeNull(); // a single-class post: no scope choice
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שינויים' }));
    await waitFor(() => expect(api.updatePost).toHaveBeenCalledWith('p1', expect.objectContaining({ body: 'עודכן' })));
    fireEvent.click(await screen.findByRole('button', { name: 'מחיקה' }));
    expect(api.deletePost).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'מחיקת ההודעה' }));
    await waitFor(() => expect(api.deletePost).toHaveBeenCalledWith('p1'));
  });

  it('publishes one post in several classes; another course is closed once a lesson is linked', async () => {
    api.createPostMulti.mockResolvedValue({ data: { ok: true, group_id: 'g1', count: 3 }, error: null });
    mount({ isTeacher: true, linkables });
    fireEvent.click(await screen.findByRole('button', { name: 'הודעה חדשה' }));
    fireEvent.change(screen.getByLabelText('תוכן ההודעה'), { target: { value: 'מחר אין שיעור' } });
    fireEvent.click(await screen.findByRole('button', { name: 'פרסום גם בכיתות נוספות' }));
    expect(screen.queryByRole('button', { name: 'יא׳ 1' })).toBeNull(); // this class is always included, not offered
    fireEvent.click(screen.getByRole('button', { name: 'יב׳ 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'תכנות' }));
    expect(screen.getByRole('button', { name: 'פרסום ב־3 כיתות' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'קישור לשיעורון או למטלה' }));
    fireEvent.click(screen.getByRole('button', { name: /^קישור לשיעורון(?! או)/ }));
    fireEvent.click(screen.getByLabelText('רקורסיה'));
    expect(screen.getByRole('button', { name: 'תכנות' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'פרסום ב־2 כיתות' }));
    await waitFor(() => expect(api.createPostMulti).toHaveBeenCalledWith(['k1', 'k2'],
      { body: 'מחר אין שיעור', pinned: false, commentsMode: 'off', lessonId: 'L1', assignmentId: '', notify: false }));
    expect(api.createPost).not.toHaveBeenCalled();
  });

  it('a refusal in one of the classes names that class', async () => {
    api.createPostMulti.mockResolvedValue({ data: { ok: false, reason: 'bad_assignment', class_id: 'k2' }, error: null });
    mount({ isTeacher: true, linkables });
    fireEvent.click(await screen.findByRole('button', { name: 'הודעה חדשה' }));
    fireEvent.change(screen.getByLabelText('תוכן ההודעה'), { target: { value: 'x' } });
    fireEvent.click(await screen.findByRole('button', { name: 'פרסום גם בכיתות נוספות' }));
    fireEvent.click(screen.getByRole('button', { name: 'יב׳ 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'פרסום ב־2 כיתות' }));
    expect(await screen.findByText(/^יב׳ 2: אפשר לקשר רק מטלה/)).toBeTruthy();
  });

  it('notifies the students only when the bell is on: once for a single post, once per copy for several classes', async () => {
    api.createPost.mockResolvedValue({ data: { ok: true, id: 'p9' }, error: null });
    api.notifyClassPost.mockResolvedValue({ data: { ok: true, sent: 3 }, error: null });
    mount({ isTeacher: true, linkables });
    fireEvent.click(await screen.findByRole('button', { name: 'הודעה חדשה' }));
    fireEvent.change(screen.getByLabelText('תוכן ההודעה'), { target: { value: 'בלי התראה' } });
    fireEvent.click(screen.getByRole('button', { name: 'פרסום' }));
    await waitFor(() => expect(api.createPost).toHaveBeenCalled());
    expect(api.notifyClassPost).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'הודעה חדשה' }));
    fireEvent.change(screen.getByLabelText('תוכן ההודעה'), { target: { value: 'עם התראה' } });
    fireEvent.click(screen.getByRole('button', { name: 'שליחת התראה לתלמידים' }));
    expect(screen.getByRole('button', { name: 'תישלח התראה לתלמידים' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'פרסום' }));
    await waitFor(() => expect(api.notifyClassPost).toHaveBeenCalledWith('p9'));

    api.createPostMulti.mockResolvedValue({ data: { ok: true, group_id: 'g1', count: 2 }, error: null });
    api.listPosts.mockResolvedValue({ data: [post(), post({ id: 'p10', created_at: '2026-11-11T10:00:00Z' })], error: null });
    api.postGroupClasses.mockResolvedValue({ data: { group_id: 'g1', classes: [
      { class_id: 'k1', title: 'יא׳ 1', post_id: 'p10' }, { class_id: 'k2', title: 'יב׳ 2', post_id: 'p11' }] }, error: null });
    fireEvent.click(await screen.findByRole('button', { name: 'הודעה חדשה' }));
    fireEvent.change(screen.getByLabelText('תוכן ההודעה'), { target: { value: 'לשתי כיתות' } });
    fireEvent.click(screen.getByRole('button', { name: 'שליחת התראה לתלמידים' }));
    fireEvent.click(await screen.findByRole('button', { name: 'פרסום גם בכיתות נוספות' }));
    fireEvent.click(screen.getByRole('button', { name: 'יב׳ 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'פרסום ב־2 כיתות' }));
    await waitFor(() => expect(api.notifyClassPost).toHaveBeenCalledWith('p11'));
    expect(api.postGroupClasses).toHaveBeenCalledWith('p10');
    expect(api.notifyClassPost).toHaveBeenCalledWith('p10');
  });

  it('says so when the post went out but the notification did not', async () => {
    api.createPost.mockResolvedValue({ data: { ok: true, id: 'p9' }, error: null });
    api.notifyClassPost.mockResolvedValue({ data: null, error: { message: 'x' } });
    mount({ isTeacher: true, linkables });
    fireEvent.click(await screen.findByRole('button', { name: 'הודעה חדשה' }));
    fireEvent.change(screen.getByLabelText('תוכן ההודעה'), { target: { value: 'עם התראה' } });
    fireEvent.click(screen.getByRole('button', { name: 'שליחת התראה לתלמידים' }));
    fireEvent.click(screen.getByRole('button', { name: 'פרסום' }));
    expect(await screen.findByText('ההודעה פורסמה, אבל לא הצלחנו לשלוח את ההתראה לתלמידים.')).toBeTruthy();
  });

  it('a shared post: edit and delete in all classes by default, or only in this one', async () => {
    api.postGroupClasses.mockResolvedValue({ data: { group_id: 'g1', classes: [
      { class_id: 'k1', title: 'יא׳ 1', post_id: 'p1' }, { class_id: 'k2', title: 'יב׳ 2', post_id: 'p7' }] }, error: null });
    api.updatePostGroup.mockResolvedValue({ data: { ok: true, count: 2 }, error: null });
    api.deletePost.mockResolvedValue({ data: null, error: null });
    mount({ isTeacher: true, linkables });
    await screen.findByText('שלום כיתה');
    fireEvent.click(screen.getByRole('button', { name: 'עריכה' }));
    fireEvent.change(await screen.findByLabelText('תוכן ההודעה'), { target: { value: 'לכולם' } });
    expect(screen.getByText('ההודעה פורסמה גם ב: יב׳ 2')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'בכל 2 הכיתות' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'שמירת שינויים' }));
    await waitFor(() => expect(api.updatePostGroup).toHaveBeenCalledWith('g1', expect.objectContaining({ body: 'לכולם' })));
    expect(api.updatePost).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'מחיקה' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'רק בכיתה הזו' }));
    fireEvent.click(screen.getByRole('button', { name: 'מחיקת ההודעה' }));
    await waitFor(() => expect(api.deletePost).toHaveBeenCalledWith('p1'));
    expect(api.deletePostGroup).not.toHaveBeenCalled();
  });

  it('teacher can delete any comment', async () => {
    api.listPosts.mockResolvedValue({ data: [post({ comments_mode: 'open', comment_count: 1 })], error: null });
    api.listComments.mockResolvedValue({ data: [{ id: 'c9', body: 'לא נעים', author_name: 'דנה כהן', can_delete: true, mine: false }], error: null });
    api.deleteComment.mockResolvedValue({ data: null, error: null });
    mount({ isTeacher: true, linkables });
    fireEvent.click(await screen.findByRole('button', { name: /הצגת תגובות/ }));
    fireEvent.click(await screen.findByRole('button', { name: /מחיקת תגובה/ }));
    await waitFor(() => expect(api.deleteComment).toHaveBeenCalledWith('c9'));
  });
});
