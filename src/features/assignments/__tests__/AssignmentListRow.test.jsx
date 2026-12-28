import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AssignmentListRow } from '../AssignmentsPage';

const base = {
  id: 'a1', title: 'מטלת חימום', status: 'published', due_at: '2026-12-31T21:59:00.000Z', programming_language: 'java',
  course: { id: 'c1', title: 'מדעי המחשב', programming_language: 'java', course_languages: [] },
  assignment_questions: [{ count: 4 }], assignment_students: [{ count: 1 }],
};
const renderRow = (a) => render(<MemoryRouter><ul><AssignmentListRow a={a} /></ul></MemoryRouter>);

describe('AssignmentListRow (28.12 compact list)', () => {
  it('reads in full to a screen reader: title, status and the facts', () => {
    renderRow(base);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/teacher/assignments/a1');
    expect(link).toHaveTextContent('מטלת חימום');
    expect(link).toHaveTextContent('פורסמה');
    expect(link).toHaveTextContent('4 שאלות');
    expect(link).toHaveTextContent('תלמיד אחד');
    expect(link).toHaveTextContent('להגשה עד');
  });

  it('no course title and no language chip for a one-language course', () => {
    renderRow(base);
    expect(screen.getByRole('link')).not.toHaveTextContent('מדעי המחשב');
    expect(screen.getByRole('link')).not.toHaveTextContent('Java');
  });

  it('shows the language as a small chip when the course has more than one', () => {
    renderRow({ ...base, programming_language: 'csharp', course: { ...base.course, course_languages: [{ programming_language: 'java' }, { programming_language: 'csharp' }] } });
    expect(screen.getByRole('link')).toHaveTextContent('C#');
  });

  it('a draft without a due date says so', () => {
    renderRow({ ...base, status: 'draft', due_at: null });
    expect(screen.getByRole('link')).toHaveTextContent('טיוטה');
    expect(screen.getByRole('link')).toHaveTextContent('ללא תאריך הגשה');
  });
});
