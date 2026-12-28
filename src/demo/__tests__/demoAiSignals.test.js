import { describe, expect, it } from 'vitest';
import { makeDb } from '../demoData';
import { addAiSignalsDemo } from '../demoAiSignals';
import { studentSignals } from '../../features/review/aiSignals';

// The review-screen demo (a7) shows one of each case: ordinary work, legitimate pastes, an AI-like answer, a copy.
describe('AI-signals demo data (M18)', () => {
  const db = makeDb();
  addAiSignalsDemo(db, '2026-12-27T16:40:00Z');
  const questions = db.assignment_questions.filter((q) => q.assignment_id === 'a7').map((q) => ({ ...q, question_type: 'code' }));
  const students = db.students.filter((s) => ['s2', 's3', 's4', 's5'].includes(s.id));
  const data = { questions, students, answers: db.answers, submissions: db.answer_submissions, activity: db.activity };
  const level = (sid, aq) => studentSignals(data, sid, db.snapshots.filter((x) => x.student_id === sid)).get(aq)?.level;
  it('levels per student', () => {
    expect([level('s2', 'a7q1'), level('s3', 'a7q1'), level('s4', 'a7q1'), level('s5', 'a7q2')]).toEqual(['low', 'low', 'high', 'medium']);
  });
});
