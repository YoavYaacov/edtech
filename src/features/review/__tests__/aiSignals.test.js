import { describe, expect, it } from 'vitest';
import { aiSignals, codeFeatures, growthStats, ownText, similarity, summarize } from '../aiSignals';

// Made-up answers in the style of a grade-10 warm-up (reader convention, natural slips) and one AI-style answer.
const STARTER = 'import java.util.Scanner;\n\npublic class Main\n{\n    public static void main(String[] args)\n    {\n        // your code here\n    }\n}';
const wrap = (body) => `import java.util.Scanner;\n\npublic class Main\n{\n    public static void main(String[] args)\n    {\n${body}\n    }\n}`;
const STUDENTS = {
  s1: wrap('        System.out.println("enter number:");\n        int num = reader.nextInt()\n            if ( num % 2 == 0 ){\n            System.out.println("Even");\n            }\n        else{ System.out.println("Odd");}'),
  s2: wrap(' System.out.println("Enter number: ") ;\nint num = reader.nextInt();\nif (num/2==0)\n{\nSystem.out.println("THE NUMBER IS EVEN");\n}\n  else\n{\n    System.out.println("THE NUMBER IS ODD")\n}'),
  s3: wrap('       int num = reader.nextInt();\n        if (num%2 == 0 ){\n        System.out.println("even"+ num);\n        }else {\n            System.out.println("odd"+ num);\n        }'),
  s4: wrap('        System.out.print("Enter Number");\n        int n = reader.nextInt();\n        if (n % 2 == 0)\n            System.out.print("Even");\n        else\n            System.out.print("odd");'),
};
const AI = wrap('        Scanner scanner = new Scanner(System.in);\n        // Read the integer from the user\n        int number = scanner.nextInt();\n        // Check whether the number is even or odd\n        if (number % 2 == 0) {\n            System.out.println("Even");\n        } else {\n            System.out.println("Odd");\n        }\n        scanner.close();');
const aq = { question_type: 'code', starter_code: STARTER };
const act = (o = {}) => ({ active_seconds: 420, paste_count: 0, typed_chars: 150, q_paste_chars: 0, app_paste_chars: 0, ext_paste_count: 0, ext_pasted_chars: 0, ext_max_paste_chars: 0, ext_kept_chars: 0, return_paste_count: 0, return_paste_max_chars: 0, ...o });
const cls = Object.entries(STUDENTS).map(([id, content]) => ({ studentId: id, name: id, content, activity: act() }));
// run(content, activity, { id }) — the answer is student id's (default: a new pupil 'x'), compared with the others
const run = (content, activity, { id = 'x', ...o } = {}) => aiSignals({ aq, content, activity, studentId: id, ownOther: [],
  classAnswers: cls.filter((c) => c.studentId !== id), classStyleAnswers: cls, snapshots: null, ...o });

describe('aiSignals (M18)', () => {
  it('ordinary student answers stay low, with no reasons', () => {
    for (const [id, content] of Object.entries(STUDENTS)) {
      const others = cls.filter((c) => c.studentId !== id);
      const r = aiSignals({ aq, content, activity: act(), studentId: id, ownOther: [], classAnswers: others, classStyleAnswers: cls, snapshots: null });
      expect(r.level, id).toBe('low');
      expect(r.reasons, id).toEqual([]);
    }
  });

  it('a paste from the question or from inside the app is shown as legitimate and never counted', () => {
    const r = run(STUDENTS.s1, act({ paste_count: 2, q_paste_chars: 55, app_paste_chars: 40, typed_chars: 30 }), { id: 's1' });
    expect(r.level).toBe('low');
    expect(r.reasons).toEqual([]);
    expect(r.legit.join(' ')).toMatch(/מהשאלה עצמה: 55/);
    expect(r.legit.join(' ')).toMatch(/מתוך האתר/);
  });

  it('a big outside paste alone stays low (one family)', () => {
    const r = run(STUDENTS.s3, act({ ext_paste_count: 1, ext_pasted_chars: 150, ext_max_paste_chars: 150, ext_kept_chars: 150, typed_chars: 5 }), { id: 's3' });
    expect(r.families).toEqual(['process']);
    expect(r.level).toBe('low');
  });

  it('paste + time + style together are high', () => {
    const r = run(AI, act({ active_seconds: 50, ext_paste_count: 1, ext_pasted_chars: 280, ext_max_paste_chars: 280, ext_kept_chars: 275, typed_chars: 4 }));
    expect(r.level).toBe('high');
    expect(r.families.sort()).toEqual(['process', 'style', 'time']);
    const text = r.reasons.map((x) => x.text).join(' | ');
    expect(text).toMatch(/scanner/);
    expect(text).toMatch(/reader/);
    expect(text).toMatch(/close\(\)/);
    expect(text).toMatch(/אנגלית/);
  });

  it('an AI answer retyped by hand (no paste) still reaches medium through style', () => {
    const r = run(AI, act());
    expect(r.families).toEqual(['style']);
    expect(r.level).toBe('medium');
  });

  it('style is compared with the student\'s own other answers', () => {
    const own = [wrap('int a = reader.nextInt()\nSystem.out.println(a)'), wrap('int b = reader.nextInt()\nif (b>0)\nSystem.out.println("yes")')];
    const clean = wrap('        int n = reader.nextInt();\n        int digits = 1;\n        if (n >= 10) {\n            digits = 2;\n        }\n        System.out.println(digits);');
    const r = run(clean, act(), { ownOther: own });
    expect(r.reasons.map((x) => x.text).join(' ')).toMatch(/נקי ומסודר/);
  });

  it('a paste right after returning to the window counts', () => {
    const r = run(STUDENTS.s1, act({ return_paste_count: 1, return_paste_max_chars: 90 }), { id: 's1' });
    expect(r.reasons[0]).toMatchObject({ family: 'process', text: expect.stringMatching(/חזר לחלון/) });
  });

  it('flags an answer almost identical to another student\'s', () => {
    const copy = STUDENTS.s2.replace('THE NUMBER IS EVEN', 'THE NUMBER IS EVEN!');
    const r = run(copy, act());
    expect(r.reasons.find((x) => x.family === 'similar')?.text).toMatch(/s2/);
    expect(similarity(ownText(STUDENTS.s1, STARTER), ownText(STUDENTS.s4, STARTER))).toBeLessThan(0.75);
  });

  it('growth: the answer appeared all at once vs built step by step', () => {
    const at = (c) => ({ taken_at: '2026-12-28T10:00:00Z', content: c });
    const jump = run(STUDENTS.s2, act(), { id: 's2', snapshots: [at(STARTER), at(STUDENTS.s2)] });
    expect(jump.reasons.find((x) => x.family === 'growth')).toBeTruthy();
    const lines = STUDENTS.s2.split('\n');
    const steps = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => at([...lines.slice(0, n), ...lines.slice(-2)].join('\n')));
    const gradual = run(STUDENTS.s2, act(), { id: 's2', snapshots: steps });
    expect(gradual.reasons.find((x) => x.family === 'growth')).toBeFalsy();
    expect(gradual.legit.join(' ')).toMatch(/בהדרגה/);
    expect(growthStats([], STARTER, STARTER).maxJump).toBe(0);
  });

  it('old counters (before M18) are shown as "source unknown" and do not count', () => {
    const r = run(STUDENTS.s1, { active_seconds: 400, paste_count: 3, pasted_chars: 171, max_paste_chars: 75 }, { id: 's1' });
    expect(r.level).toBe('low');
    expect(r.notes.join(' ')).toMatch(/מקור לא ידוע/);
  });

  it('no snapshots (written before M18): tool 7 says nothing, and the panel says what was not checked', () => {
    const r = run(STUDENTS.s2, { active_seconds: 400, paste_count: 1, pasted_chars: 30, max_paste_chars: 30 }, { id: 's2', snapshots: [] });
    expect(r.reasons).toEqual([]);
    expect(r.notes.join(' ')).toMatch(/לפני עדכון הזיהוי/);
    expect(r.notes.join(' ')).toMatch(/הדבקה אחת, מקור לא ידוע/);
  });

  it('"clean code" needs perfect indentation, not just no detected slips', () => {
    const own = [wrap('int a = reader.nextInt()\nSystem.out.println(a)'), wrap('int b = reader.nextInt()\nif (b>0)\nSystem.out.println("yes")')];
    const broken = wrap('        int age = reader.nextInt();\n        if (age>14){\n            System.out.println("a");\n              else{\n            System.out.println("b");\n            }\n        }');
    expect(run(broken, act(), { ownOther: own }).reasons).toEqual([]);
  });

  it('features: slips and tidy code', () => {
    expect(codeFeatures(STUDENTS.s2).slips).toBeGreaterThan(0);
    expect(codeFeatures(AI).slips).toBe(0);
    expect(codeFeatures(AI).scanner).toBe('scanner');
  });

  it('summarize: the highest level and how many answers reached it', () => {
    const r = (level, n) => ({ level, reasons: Array.from({ length: n }, () => ({})) });
    expect(summarize([r('low', 1), r('medium', 2), r('medium', 2), null])).toEqual({ level: 'medium', count: 2, total: 3, withSigns: 3 });
    expect(summarize([r('low', 0), r('low', 0)])).toEqual({ level: 'low', count: 2, total: 2, withSigns: 0 });
    expect(summarize([])).toBeNull();
  });
});

describe('ownText and the old Hebrew placeholder', () => {
  it('a placeholder left from the old starter code is not counted as the student\'s text', () => {
    const answer = '    {\n        // השלם כאן\n        int x = 5;\n    }';
    expect(ownText(answer, STARTER)).toBe('        int x = 5;');
  });
});
