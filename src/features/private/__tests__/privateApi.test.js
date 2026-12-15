import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ ensure: vi.fn(), courses: vi.fn() }));
vi.mock('../../classes/classesApi', () => ({ ensurePersonalClass: m.ensure }));
vi.mock('../../students/studentsApi', () => ({ fetchStudentCourses: m.courses }));

import { openPrivatePage } from '../privateApi';
import { classLabel, isRegularClass } from '../../classes/classKind';

const ok = (data) => Promise.resolve({ data, error: null });
const c1 = { id: 'c1', title: 'מתמטיקה', is_archived: false };
const c2 = { id: 'c2', title: 'מדעי המחשב', is_archived: false };
beforeEach(() => { m.ensure.mockReset(); m.courses.mockReset(); });

describe('openPrivatePage (M12)', () => {
  it('opens the asked course, or the first active one, and returns the personal class', async () => {
    m.courses.mockReturnValue(ok([{ course: { ...c1, is_archived: true } }, { course: c1 }, { course: c2 }]));
    m.ensure.mockReturnValue(ok({ ok: true, class_id: 'kp1' }));
    expect(await openPrivatePage('s1', 'c2')).toEqual({ classId: 'kp1', course: c2 });
    expect(m.ensure).toHaveBeenLastCalledWith('c2', 's1');
    await openPrivatePage('s1', null);
    expect(m.ensure).toHaveBeenLastCalledWith('c1', 's1');
  });
  it('a student with no course gets no page and nothing is made', async () => {
    m.courses.mockReturnValue(ok([]));
    expect(await openPrivatePage('s1')).toEqual({ error: 'noCourse' });
    expect(m.ensure).not.toHaveBeenCalled();
  });
  it('passes the server\'s reason on (in a class, not enrolled, not mine) and a failure as failed', async () => {
    m.courses.mockReturnValue(ok([{ course: c1 }]));
    m.ensure.mockReturnValue(ok({ ok: false, reason: 'in_class', class_id: 'k9' }));
    expect(await openPrivatePage('s1')).toMatchObject({ error: 'in_class', classId: 'k9' });
    m.ensure.mockReturnValue(Promise.resolve({ data: null, error: { message: 'x' } }));
    expect(await openPrivatePage('s1')).toMatchObject({ error: 'failed' });
  });
});

describe('classKind', () => {
  it('rows from before M12 are regular classes; a personal class is marked when listed', () => {
    expect(isRegularClass({ id: 'k1' })).toBe(true);
    expect(isRegularClass({ kind: 'class' })).toBe(true);
    expect(isRegularClass({ kind: 'personal' })).toBe(false);
    expect(classLabel({ title: 'נועה', kind: 'personal' }, 'תלמיד פרטי')).toBe('נועה · תלמיד פרטי');
    expect(classLabel({ title: 'יא׳ 1', kind: 'class' }, 'תלמיד פרטי')).toBe('יא׳ 1');
  });
});
