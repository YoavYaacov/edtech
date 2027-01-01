// Demo mirror of the live lesson (M28) — the real rules (who may do what, what students see) are in the migration and
// its tests. Kept in memory for this tab. The class has no Realtime in demo mode, so a student sees what is here.
const NOW = () => new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const uid = (p) => `${p}${Math.random().toString(36).slice(2, 8)}`;

const LOOP = 'public class Main\n{\n    public static void main(String[] args)\n    {\n        for (int i = 1; i <= 5; i++)\n        {\n            System.out.println("שורה " + i);\n        }\n    }\n}\n';
const COUNT = 'import java.util.Scanner;\n\npublic class Main\n{\n    public static void main(String[] args)\n    {\n        Scanner in = new Scanner(System.in);\n        System.out.print("כמה מספרים? ");\n        int n = in.nextInt();\n        int count = 0;\n        for (int i = 0; i < n; i++)\n        {\n            int x = in.nextInt();\n            if (x % 2 == 0)\n            {\n                count++;\n            }\n        }\n        System.out.println("זוגיים: " + count);\n    }\n}\n';
const NESTED = 'public class Main\n{\n    public static void main(String[] args)\n    {\n        for (int row = 1; row <= 4; row++)\n        {\n            for (int col = 1; col <= row; col++)\n            {\n                System.out.print("* ");\n            }\n            System.out.println();\n        }\n    }\n}\n';
const run = (rev, lines, status = 'OK') => ({ id: 'r1', rev, st: 'done', status, lines, ms: 412 });

// a parabola-ish sketch for the demo board (y = x³ − 3x² drawn on axes centred at 340, 340, 80 px per unit)
function curve() {
  const p = [];
  for (let x = -0.9; x <= 3.15; x += 0.05) { p.push(Math.round((340 + x * 80) * 10) / 10, Math.round((340 - (x ** 3 - 3 * x * x) * 40) * 10) / 10); }
  return p;
}
const IMG = 'k1/00000000-0000-4000-8000-000000000004/00000000-0000-4000-8000-0000000000a1.webp';
function demoBoard() {
  let z = 0;
  const o = (id, v) => ({ id, z: ++z, v });
  return [
    { id: '_bg', z: -2, v: { k: 'bg', v: 'grid' } },
    { id: '_view', z: -1, v: { k: 'view', b: [-40, -30, 1240, 640] } },
    o('t1', { k: 'm', c: '#1f2937', s: 30, b: [0, -10, 640], md: '**חקירת פונקציה:** $f(x) = x^3 - 3x^2$' }),
    o('ax', { k: 'x', c: '#8d99ae', w: 3, b: [80, 110, 520, 460] }),
    o('mk', { k: 's', c: '#fde047', w: 22, h: 1, p: [690, 236, 760, 238, 860, 236, 960, 237] }),
    o('cv', { k: 's', c: '#2563eb', w: 5, p: curve() }),
    o('f1', { k: 'f', c: '#7c3aed', s: 34, x: 680, y: 130, tex: "f'(x) = 3x^2 - 6x" }),
    o('f2', { k: 'f', c: '#1f2937', s: 34, x: 680, y: 200, tex: "f'(x) = 0 \\Rightarrow x = 0,\\ x = 2" }),
    o('el', { k: 'e', c: '#e8590c', w: 4, b: [310, 312, 60, 56] }),
    o('ar', { k: 'l', c: '#0e9aa7', w: 4, a: [765, 430, 512, 494], ar: 1 }),
    o('t2', { k: 'm', c: '#0e9aa7', s: 26, b: [700, 395, 300], md: 'מינימום ב־$(2, -4)$' }),
    o('t3', { k: 'm', c: '#e8590c', s: 26, b: [120, 290, 190], md: 'מקסימום' }),
    o('im', { k: 'i', b: [1010, 440, 220, 138], src: IMG }),
  ];
}

export function makeLiveDemo({ isStudent, db = null, studentId = () => 's1' }) {
  const item = (id, lesson_id, position, title, code, o = {}) => ({ id, lesson_id, position, kind: 'code', title, language: 'java', data: {},
    code, base_code: o.base ?? code, rev: 3, at_line: o.at ?? null, highlight: o.hl ?? [], last_run: o.run ?? null, is_public: true, created_at: NOW() });
  const lessons = [
    { id: 'lv3', class_id: 'k1', title: 'לולאות: מונה וסכום', status: 'live', active_item_id: 'li32', seq: 12, started_at: ago(18), ended_at: null, created_at: ago(20) },
    { id: 'lv1', class_id: 'k3', title: 'לולאות for', status: 'ended', active_item_id: 'li11', seq: 40, started_at: ago(60 * 26), ended_at: ago(60 * 25), created_at: ago(60 * 26) },
    { id: 'lv2', class_id: 'k3', title: 'מערכים: הכנה', status: 'draft', active_item_id: 'li21', seq: 0, started_at: null, ended_at: null, created_at: ago(90) },
    { id: 'lv4', class_id: 'k1', title: 'חקירת פונקציה', status: 'live', active_item_id: 'li41', seq: 4, started_at: ago(9), ended_at: null, created_at: ago(10), side: null },
  ];
  const items = [
    item('li31', 'lv3', 0, 'לולאה פשוטה', LOOP, { run: run(3, [{ k: 'out', t: 'שורה 1\nשורה 2\nשורה 3\nשורה 4\nשורה 5\n' }]) }),
    item('li32', 'lv3', 1, 'לולאה עם מונה', COUNT, { at: 14, hl: [14, 15, 16, 17], base: COUNT.replace('            if (x % 2 == 0)\n            {\n                count++;\n            }\n', '            // your code here\n'),
      run: run(3, [{ k: 'out', t: 'כמה מספרים? ' }, { k: 'in', t: '4\n' }, { k: 'in', t: '3 8 10 7\n' }, { k: 'out', t: 'זוגיים: 2\n' }]) }),
    item('li33', 'lv3', 2, 'לולאה מקוננת', NESTED),
    item('li11', 'lv1', 0, 'הדפסה בלולאה', LOOP, { run: run(3, [{ k: 'out', t: 'שורה 1\nשורה 2\nשורה 3\nשורה 4\nשורה 5\n' }]) }),
    item('li12', 'lv1', 1, 'משולש כוכביות', NESTED, { run: run(3, [{ k: 'out', t: '* \n* * \n* * * \n* * * * \n' }]) }),
    item('li21', 'lv2', 0, '', 'public class Main\n{\n    public static void main(String[] args)\n    {\n        int[] arr = new int[5];\n        // your code here\n    }\n}\n', { }),
    { ...item('li41', 'lv4', 0, 'נגזרת וקיצון', '', {}), kind: 'board', rev: 1 },
    { ...item('li42', 'lv4', 1, '', '', {}), kind: 'board', rev: 0 },
  ];
  const boards = new Map([['li41', demoBoard()], ['li42', [{ id: '_bg', z: -2, v: { k: 'bg', v: 'dots' } }]]]);
  // the question beside the board: title, text, parts and image paths only (the real copy is made by live_set_side)
  const sideOf = (qid) => {
    const q = db?.questions?.find((x) => x.id === qid);
    if (!q) return null;
    const parts = (db.qparts ?? []).filter((x) => x.question_id === qid).sort((a, b) => a.position - b.position)
      .map((x) => ({ label: x.label, body: x.body_md, images: (x.question_part_images ?? []).map((im) => ({ path: im.path, w: im.width, h: im.height, alt: im.alt_text })) }));
    const images = (db.qimages ?? []).filter((x) => x.question_id === qid).map((im) => ({ path: im.path, w: im.width, h: im.height, alt: im.alt_text }));
    return { q: qid, title: q.title, body: q.body_md, type: q.question_type, images, parts, paths: [...images, ...parts.flatMap((x) => x.images)].map((x) => x.path) };
  };
  lessons.find((l) => l.id === 'lv4').side = sideOf('dq11');
  items.find((i) => i.id === 'li41').q = 'dq11'; // every board keeps its own question (M33)
  // who writes the code (M32): two raised hands in the open code lesson, for the teacher's list
  lessons.forEach((l) => { l.control_user = null; l.hands = []; });
  lessons.find((l) => l.id === 'lv3').hands = [{ u: 's7', at: ago(1) }, { u: 's12', at: ago(0.5) }];
  const nameOf = (id) => db?.students?.find((x) => x.id === id)?.full_name ?? '';
  const rosterOf = (classId) => (db?.class_students ?? []).filter((x) => x.class_id === classId).map((x) => ({ u: x.student_id, name: nameOf(x.student_id) }))
    .concat((db?.classes ?? []).filter((c) => c.id === classId && c.personal_student_id).map((c) => ({ u: c.personal_student_id, name: nameOf(c.personal_student_id) })))
    .sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const controlOf = (l, manage) => {
    if (manage) return { u: l.control_user, name: l.control_user ? nameOf(l.control_user) : null, hands: l.hands.map((h) => ({ ...h, name: nameOf(h.u) })), roster: rosterOf(l.class_id) };
    const me = studentId();
    return { me: l.control_user === me, other: Boolean(l.control_user) && l.control_user !== me, hand: l.hands.some((h) => h.u === me) };
  };
  const lessonOf = (id) => lessons.find((l) => l.id === id);
  const itemsOf = (id) => items.filter((i) => i.lesson_id === id).sort((a, b) => a.position - b.position);
  const json = (i, manage) => ({ id: i.id, position: i.position, kind: i.kind, title: i.title, language: i.language, data: i.data, code: i.code,
    ...(manage ? { base_code: i.base_code } : {}), rev: i.rev, at_line: i.at_line, highlight: i.highlight, run: i.last_run });
  const classTitle = { k1: 'יא׳ 1', k3: 'קבוצת תכנות' };
  const course = { k1: 'c1', k3: 'c2' };
  const bump = (l) => { l.seq += 1; };

  return function liveRpc(name, a) {
    if (!name.startsWith('live_')) return undefined;
    const manage = !isStudent();
    switch (name) {
      case 'live_state': {
        const l = lessonOf(a.p_lesson_id);
        if (!l || (!manage && l.status === 'draft') || (!manage && l.class_id !== 'k1')) return { ok: false, reason: 'not_found' };
        return { ok: true, can_manage: manage, lesson: { ...l, mode: 'teach', class_title: classTitle[l.class_id] ?? 'כיתה', course_id: course[l.class_id] ?? 'c2', members: 30, side: l.side ?? null, control: controlOf(l, manage) },
          items: itemsOf(l.id).map((i) => json(i, manage)) };
      }
      case 'live_list': return lessons.filter((l) => l.class_id === a.p_class_id && (manage || l.status !== 'draft'))
        .sort((x, y) => (['live', 'paused'].includes(y.status) - ['live', 'paused'].includes(x.status)) || (y.started_at ?? y.created_at).localeCompare(x.started_at ?? x.created_at))
        .map((l) => ({ id: l.id, title: l.title, status: l.status, started_at: l.started_at, ended_at: l.ended_at, created_at: l.created_at, items: itemsOf(l.id).length }));
      case 'live_create': {
        if (a.p_status === 'live' && lessons.some((l) => l.class_id === a.p_class_id && ['live', 'paused'].includes(l.status))) return { ok: false, reason: 'already_live' };
        const id = uid('lv');
        lessons.push({ id, class_id: a.p_class_id, title: a.p_title ?? '', status: a.p_status, active_item_id: null, seq: 0, started_at: a.p_status === 'live' ? NOW() : null, ended_at: null, created_at: NOW() });
        const from = a.p_from ? itemsOf(a.p_from) : [];
        if (from.length) from.forEach((i, n) => items.push({ ...i, id: uid('li'), lesson_id: id, position: n, rev: 0, last_run: null, highlight: [] }));
        else items.push({ ...item(uid('li'), id, 0, a.p_item_title ?? '', a.p_code ?? '', {}), kind: a.p_kind === 'board' ? 'board' : 'code' });
        lessonOf(id).active_item_id = itemsOf(id)[0].id;
        return { ok: true, lesson_id: id };
      }
      case 'live_set_status': {
        const l = lessonOf(a.p_lesson_id);
        if (!l) return { ok: false };
        if (l.status === 'ended') return { ok: false, reason: 'ended' };
        l.status = a.p_status; if (a.p_status !== 'live') { l.control_user = null; l.hands = []; } if (a.p_status === 'ended') l.ended_at = NOW(); if (!l.started_at) l.started_at = NOW(); bump(l);
        return { ok: true, status: l.status };
      }
      case 'live_set_title': { const l = lessonOf(a.p_lesson_id); if (l) l.title = a.p_title ?? ''; return { ok: true }; }
      case 'live_add_item': {
        const l = lessonOf(a.p_lesson_id);
        const id = uid('li');
        items.push({ ...item(id, l.id, itemsOf(l.id).length, a.p_title ?? '', a.p_code ?? '', {}), kind: a.p_kind === 'board' ? 'board' : 'code' });
        items.find((i) => i.id === id).language = a.p_language ?? 'java';
        l.active_item_id = id; bump(l);
        return { ok: true, item_id: id };
      }
      case 'live_duplicate_item': {
        const src = items.find((i) => i.id === a.p_item_id);
        const id = uid('li');
        itemsOf(src.lesson_id).forEach((i) => { if (i.position > src.position) i.position += 1; });
        items.push({ ...src, id, position: src.position + 1, title: a.p_title ?? src.title });
        if (boards.has(src.id)) boards.set(id, boards.get(src.id).map((o) => ({ ...o })));
        lessonOf(src.lesson_id).active_item_id = id;
        return { ok: true, item_id: id };
      }
      case 'live_update_item': {
        const i = items.find((x) => x.id === a.p_item_id);
        if (a.p_title != null) i.title = a.p_title; if (a.p_language) i.language = a.p_language;
        return { ok: true };
      }
      case 'live_reorder_items': (a.p_ids ?? []).forEach((id, n) => { const i = items.find((x) => x.id === id); if (i) i.position = n; }); return { ok: true };
      case 'live_delete_item': {
        const i = items.find((x) => x.id === a.p_item_id);
        if (itemsOf(i.lesson_id).length <= 1) return { ok: false, reason: 'last_item' };
        items.splice(items.indexOf(i), 1);
        const l = lessonOf(i.lesson_id);
        if (l.active_item_id === i.id) l.active_item_id = itemsOf(l.id)[Math.min(i.position, itemsOf(l.id).length - 1)].id;
        return { ok: true, active_item_id: l.active_item_id };
      }
      case 'live_set_active': {
        const l = lessonOf(a.p_lesson_id);
        const it = items.find((x) => x.id === a.p_item_id);
        l.active_item_id = a.p_item_id; l.side = it?.q ? sideOf(it.q) : null; bump(l);
        return { ok: true };
      }
      case 'live_push': {
        const i = items.find((x) => x.id === a.p_item_id);
        if (lessonOf(i.lesson_id).status === 'ended') return { ok: false, reason: 'ended' };
        if (i.code !== a.p_code) i.rev += 1;
        i.code = a.p_code; i.at_line = a.p_at_line; if (a.p_highlight) i.highlight = a.p_highlight;
        return { ok: true, rev: i.rev };
      }
      case 'live_push_run': { const i = items.find((x) => x.id === a.p_item_id); i.last_run = a.p_run; return { ok: true }; }
      case 'live_set_base': { const i = items.find((x) => x.id === a.p_item_id); i.base_code = a.p_code; return { ok: true }; }
      // M32. Demo only: with no teacher on the other end, a student's raised hand is approved at once, so the student's
      // side of writing can be tried.
      case 'live_hand': {
        const l = lessonOf(a.p_lesson_id);
        if (!l || l.status !== 'live') return { ok: false, reason: 'not_live' };
        const who = manage ? a.p_student : studentId();
        l.hands = l.hands.filter((h) => h.u !== who);
        if (a.p_up && !manage) { l.control_user = who; }
        bump(l);
        return { ok: true };
      }
      case 'live_control': {
        const l = lessonOf(a.p_lesson_id);
        if (!l || l.status !== 'live') return { ok: false, reason: 'not_live' };
        l.control_user = a.p_student ?? null;
        if (a.p_student) l.hands = l.hands.filter((h) => h.u !== a.p_student);
        bump(l);
        return { ok: true };
      }
      case 'live_release': { const l = lessonOf(a.p_lesson_id); if (l?.control_user === studentId()) l.control_user = null; return { ok: true }; }
      case 'live_board': {
        const i = items.find((x) => x.id === a.p_item_id);
        if (!i) return { ok: false, reason: 'not_found' };
        return { ok: true, rev: i.rev, objects: (boards.get(i.id) ?? []).slice().sort((x, y) => x.z - y.z) };
      }
      case 'live_board_push': {
        const i = items.find((x) => x.id === a.p_item_id);
        if (!i || i.kind !== 'board') return { ok: false, reason: 'invalid_input' };
        if (lessonOf(i.lesson_id).status === 'ended') return { ok: false, reason: 'ended' };
        const m = new Map((boards.get(i.id) ?? []).map((o) => [o.id, o]));
        for (const op of a.p_ops ?? []) {
          if (op.o === 'put') m.set(op.id, { id: op.id, z: op.z ?? 0, v: op.v });
          else if (op.o === 'pts') { const o = m.get(op.id); if (o?.v?.k === 's') m.set(op.id, { ...o, v: { ...o.v, p: [...(o.v.p ?? []), ...op.p] } }); }
          else if (op.o === 'del') m.delete(op.id);
          else if (op.o === 'clr') m.clear();
        }
        boards.set(i.id, [...m.values()]);
        i.rev += 1;
        return { ok: true, rev: i.rev };
      }
      case 'live_set_side': {
        const l = lessonOf(a.p_lesson_id);
        l.side = a.p_question_id ? sideOf(a.p_question_id) : null;
        if (a.p_question_id && !l.side) return { ok: false, reason: 'not_found' };
        const it = items.find((x) => x.id === l.active_item_id);
        if (it) it.q = a.p_question_id ?? null;
        bump(l);
        return { ok: true };
      }
      case 'live_delete': {
        const l = lessonOf(a.p_lesson_id);
        if (!l) return { ok: false, reason: 'not_found' };
        lessons.splice(lessons.indexOf(l), 1);
        return { ok: true };
      }
      case 'live_delete_draft': {
        const l = lessonOf(a.p_lesson_id);
        if (!l || l.status !== 'draft') return { ok: false, reason: 'not_draft' };
        lessons.splice(lessons.indexOf(l), 1);
        return { ok: true };
      }
      default: return { ok: false };
    }
  };
}
