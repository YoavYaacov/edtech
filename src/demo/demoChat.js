// Demo mirror of the chat functions (M11). The real rules live in the migration and its tests; this only has to
// behave the same for the screens: who sees which conversation, unread counts, teacher tools, reports, write blocks.
// A message written in the demo gets a made-up answer a few seconds later, so the live updating can be seen.
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const uid = (p) => `${p}${Math.random().toString(36).slice(2, 8)}`;

export function makeChatDemo({ db, isStudent, me, teacherId, teacherName, courseTitle }) {
  const T = teacherId;
  const nameOf = (id) => (id === T ? teacherName : db.students.find((s) => s.id === id)?.full_name ?? '');
  const threads = [
    { id: 'ch-k1', kind: 'class', teacher_id: T, student_id: null, class_id: 'k1', muted: false },
    { id: 'ch-k3', kind: 'class', teacher_id: T, student_id: null, class_id: 'k3', muted: false },
    { id: 'ch-s1', kind: 'direct', teacher_id: T, student_id: 's1', class_id: null, muted: false },
    { id: 'ch-s5', kind: 'direct', teacher_id: T, student_id: 's5', class_id: null, muted: false },
    { id: 'ch-s48', kind: 'direct', teacher_id: T, student_id: 's48', class_id: null, muted: false },
  ];
  const msg = (thread, author, body, min, extra = {}) => ({ id: uid('cm'), thread_id: thread, author_id: author, body, pinned: false,
    created_at: ago(min), updated_at: ago(min), deleted_at: null, ...extra });
  const messages = [
    msg('ch-k1', T, 'שלום לכולם! כאן אפשר לשאול על החומר ועל המטלות. **מבחן ביום חמישי** על פונקציה ריבועית.', 60 * 26, { pinned: true }),
    msg('ch-k1', 's3', 'המבחן כולל גם את הנוסחה $x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}$?', 60 * 25),
    msg('ch-k1', T, 'כן, וגם שרטוט פרבולה לפי קודקוד.', 60 * 25 - 4),
    msg('ch-k1', 's7', 'אפשר לקבל עוד תרגול על קודקוד?', 95),
    msg('ch-k1', 's12', 'גם אני צריכה', 94),
    msg('ch-k1', 's9', 'מי רוצה ללמוד ביחד מחר בהפסקה?', 40),
    msg('ch-k1', 's1', 'אני! בספרייה?', 38),
    msg('ch-k1', 's9', 'כן 👍', 37),
    msg('ch-k3', 's44', 'הלולאה בשאלה 3 לא עוצרת, מה עושים?', 300),
    msg('ch-k3', T, 'בדקו שהמשתנה בתנאי משתנה בתוך הלולאה.', 290),
    msg('ch-s1', 's1', 'היי, לא הבנתי את סעיף ב׳ בשאלה 4.', 60 * 3),
    msg('ch-s1', T, 'נסי קודם למצוא את נקודות החיתוך עם ציר x, ואז לחשב את הקודקוד.', 60 * 3 - 10),
    msg('ch-s1', 's1', 'הצלחתי, תודה!', 12),
    msg('ch-s5', 's5', 'אני אגיש את המטלה מחר, הייתי חולה.', 25),
    msg('ch-s48', T, 'שלום! העליתי לך דף תרגול על סדרות בדף האישי.', 60 * 20),
    msg('ch-s48', 's48', 'מעולה, אתחיל היום.', 60 * 19),
  ];
  const reads = new Map(); // `${thread}:${user}` → iso
  const read = (th, u, at = new Date().toISOString()) => reads.set(`${th}:${u}`, at);
  // the teacher already read everything but s1's last message and s5's; the student s1 has two unread in the class chat
  for (const th of threads) read(th.id, T, ago(30));
  read('ch-s1', T, ago(60 * 3 - 10)); read('ch-s5', T, ago(60));
  read('ch-k1', 's1', ago(39)); read('ch-s1', 's1', ago(11)); read('ch-s48', 's48', ago(60 * 10));
  const blocks = new Set(['ch-k1:s12']);
  const notifyOff = new Set(); // M26: '<thread>:<user>' class chats muted for phone notifications
  const reports = [{ message_id: messages[5].id, reporter_id: 's4', handled: false }];
  let retention = 12;

  const myId = () => (isStudent() ? me : T);
  const classOk = (c) => c && (c.kind ?? 'class') === 'class';
  const memberOf = (classId, sid) => db.class_students.some((m) => m.class_id === classId && m.student_id === sid);
  function access(th) {
    if (!th) return null;
    const u = myId();
    if (th.kind === 'direct') return u === T ? 'teacher' : th.student_id === u ? 'student' : null;
    const c = db.classes.find((x) => x.id === th.class_id);
    if (!classOk(c)) return null;
    return u === T ? 'teacher' : memberOf(c.id, u) ? 'student' : null;
  }
  const live = (th) => messages.filter((m) => m.thread_id === th.id);
  function json(m, role) {
    const open = reports.filter((r) => r.message_id === m.id && !r.handled).length;
    return { id: m.id, body: m.deleted_at ? null : m.body, deleted: Boolean(m.deleted_at), author_name: nameOf(m.author_id),
      author_id: role === 'teacher' ? m.author_id : null, mine: m.author_id === myId(), from_teacher: m.author_id === T,
      pinned: m.pinned && !m.deleted_at, created_at: m.created_at, updated_at: m.updated_at,
      reports: role === 'teacher' ? open : null, reported: role === 'student' ? reports.some((r) => r.message_id === m.id && r.reporter_id === myId()) : null };
  }
  const touch = (m) => { m.updated_at = new Date().toISOString(); };
  function findOrMake(kind, teacher, student, classId) {
    let th = threads.find((x) => x.kind === kind && (kind === 'direct' ? x.student_id === student : x.class_id === classId));
    if (!th) { th = { id: uid('ch'), kind, teacher_id: teacher, student_id: student, class_id: classId, muted: false }; threads.push(th); }
    return th;
  }
  function candidates() {
    const u = myId();
    if (u === T) {
      return [
        ...db.classes.filter(classOk).map((c) => ({ kind: 'class', class_id: c.id, person_id: null, title: c.title, course_title: courseTitle(c.course_id),
          th: threads.find((x) => x.kind === 'class' && x.class_id === c.id) })),
        ...db.students.map((s) => ({ kind: 'direct', class_id: null, person_id: s.id, title: s.full_name, course_title: null,
          th: threads.find((x) => x.kind === 'direct' && x.student_id === s.id) })),
      ];
    }
    return [
      ...db.classes.filter((c) => classOk(c) && memberOf(c.id, u)).map((c) => ({ kind: 'class', class_id: c.id, person_id: null, title: c.title,
        course_title: courseTitle(c.course_id), th: threads.find((x) => x.kind === 'class' && x.class_id === c.id) })),
      { kind: 'direct', class_id: null, person_id: T, title: teacherName, course_title: null, th: threads.find((x) => x.kind === 'direct' && x.student_id === u) },
    ];
  }
  function myChats() {
    const u = myId();
    return candidates().map(({ th, ...c }) => {
      const list = th ? live(th).filter((m) => !m.deleted_at) : [];
      const last = list[list.length - 1];
      const seen = th ? reads.get(`${th.id}:${u}`) ?? '' : '';
      return { ...c, thread_id: th?.id ?? null, muted: th?.muted ?? false, last_body: last?.body?.slice(0, 140) ?? null, last_at: last?.created_at ?? null,
        last_mine: last ? last.author_id === u : null, unread: list.filter((m) => m.author_id !== u && m.created_at > seen).length };
    }).sort((x, y) => (x.last_at === y.last_at ? 0 : !x.last_at ? 1 : !y.last_at ? -1 : x.last_at < y.last_at ? 1 : -1));
  }

  // a made-up answer a few seconds after the demo user writes, from the other side of the conversation
  const ANSWERS = ['תודה, ראיתי.', 'אוקיי, אנסה ככה.', 'מעולה 🙂', 'אפשר עוד דוגמה?', 'הבנתי עכשיו!'];
  function answerLater(th) {
    const from = th.kind === 'direct' ? (myId() === T ? th.student_id : T)
      : myId() === T ? db.class_students.find((m) => m.class_id === th.class_id && m.student_id !== me)?.student_id : T;
    if (!from) return;
    setTimeout(() => {
      const body = ANSWERS[Math.floor(Math.random() * ANSWERS.length)];
      const now = new Date().toISOString();
      messages.push({ id: uid('cm'), thread_id: th.id, author_id: from, body, pinned: false, created_at: now, updated_at: now, deleted_at: null });
    }, 2500);
  }

  return function handle(name, a) {
    const th = a.p_thread_id ? threads.find((x) => x.id === a.p_thread_id) : null;
    const m = a.p_message_id ? messages.find((x) => x.id === a.p_message_id) : null;
    const role = th ? access(th) : m ? access(threads.find((x) => x.id === m.thread_id)) : null;
    switch (name) {
      case 'my_chats': return myChats();
      case 'my_chat_unread': return myChats().reduce((n, c) => n + c.unread, 0);
      case 'open_chat': {
        const u = myId();
        if (a.p_kind === 'direct') {
          if (u === T && db.students.some((s) => s.id === a.p_target)) return { ok: true, thread_id: findOrMake('direct', T, a.p_target, null).id };
          if (u !== T && a.p_target === T) return { ok: true, thread_id: findOrMake('direct', T, u, null).id };
          return { ok: false, reason: 'not_allowed' };
        }
        const c = db.classes.find((x) => x.id === a.p_target);
        if (!classOk(c) || (u !== T && !memberOf(c.id, u))) return { ok: false, reason: 'not_allowed' };
        return { ok: true, thread_id: findOrMake('class', T, null, c.id).id };
      }
      case 'chat_thread_info': {
        if (!role) return { __error: true };
        const c = th.kind === 'class' ? db.classes.find((x) => x.id === th.class_id) : null;
        return { ok: true, kind: th.kind, role, title: c ? c.title : nameOf(role === 'teacher' ? th.student_id : T), course_title: c ? courseTitle(c.course_id) : null,
          class_id: th.class_id, person_id: th.kind === 'direct' ? (role === 'teacher' ? th.student_id : T) : null,
          members: c ? db.class_students.filter((x) => x.class_id === c.id).length : null, muted: th.muted, retention_months: retention,
          blocked: role === 'teacher' && c ? [...blocks].filter((k) => k.startsWith(`${th.id}:`)).map((k) => k.split(':')[1]).map((id) => ({ id, name: nameOf(id) })) : null };
      }
      case 'chat_feed': {
        if (!role) return { __error: true };
        const all = live(th);
        let list;
        let more = false;
        if (a.p_since) list = all.filter((x) => x.updated_at > a.p_since);
        else {
          const older = all.filter((x) => !a.p_before || x.created_at < a.p_before);
          list = older.slice(-(a.p_limit ?? 60));
          more = older.length > list.length;
        }
        const blocked = role === 'student' && th.kind === 'class' && blocks.has(`${th.id}:${myId()}`);
        return { ok: true, role, kind: th.kind, muted: th.muted, blocked, can_write: role === 'teacher' || !(th.muted || blocked), now: new Date().toISOString(),
          messages: list.map((x) => json(x, role)), has_more: more, pinned: all.filter((x) => x.pinned && !x.deleted_at).map((x) => json(x, role)) };
      }
      case 'send_chat_message': {
        if (!role) return { __error: true };
        const body = String(a.p_body ?? '').trim();
        if (!body || body.length > 2000) return { ok: false, reason: 'invalid_input' };
        if (role === 'student' && th.kind === 'class' && th.muted) return { ok: false, reason: 'muted' };
        if (role === 'student' && th.kind === 'class' && blocks.has(`${th.id}:${myId()}`)) return { ok: false, reason: 'blocked' };
        const now = new Date().toISOString();
        const id = uid('cm');
        messages.push({ id, thread_id: th.id, author_id: myId(), body, pinned: false, created_at: now, updated_at: now, deleted_at: null });
        read(th.id, myId(), now);
        answerLater(th);
        return { ok: true, id, created_at: now };
      }
      case 'mark_chat_read': if (role) read(th.id, myId()); return null;
      // M26: phone notifications per class chat, muted for me only (this tab)
      case 'chat_notify_state': if (!role) return { __error: true }; return { ok: true, can_mute: th.kind === 'class', muted: notifyOff.has(`${th.id}:${myId()}`) };
      case 'set_chat_notify': {
        if (!role) return { __error: true };
        if (th.kind !== 'class') return { ok: false, reason: 'not_class' };
        if (a.p_muted) notifyOff.add(`${th.id}:${myId()}`); else notifyOff.delete(`${th.id}:${myId()}`);
        return { ok: true, muted: Boolean(a.p_muted) };
      }
      case 'delete_chat_message': {
        if (!role || (role === 'student' && m.author_id !== myId())) return { __error: true };
        if (!m.deleted_at) { m.deleted_at = new Date().toISOString(); m.pinned = false; touch(m); reports.forEach((r) => { if (r.message_id === m.id) r.handled = true; }); }
        return { ok: true };
      }
      case 'set_chat_message_pinned': if (role !== 'teacher') return { __error: true }; m.pinned = Boolean(a.p_pinned); touch(m); return { ok: true };
      case 'set_chat_muted': if (role !== 'teacher') return { __error: true }; if (th.kind !== 'class') return { ok: false, reason: 'not_class' }; th.muted = Boolean(a.p_muted); return { ok: true };
      case 'set_chat_write_block': {
        if (role !== 'teacher') return { __error: true };
        const k = `${th.id}:${a.p_student_id}`;
        if (a.p_blocked) blocks.add(k); else blocks.delete(k);
        return { ok: true };
      }
      case 'report_chat_message': {
        if (role !== 'student' || m.author_id === myId() || m.deleted_at) return { ok: false, reason: 'not_allowed' };
        if (!reports.some((r) => r.message_id === m.id && r.reporter_id === myId())) reports.push({ message_id: m.id, reporter_id: myId(), handled: false });
        touch(m); return { ok: true };
      }
      case 'dismiss_chat_reports': if (role !== 'teacher') return { __error: true }; reports.forEach((r) => { if (r.message_id === m.id) r.handled = true; }); touch(m); return { ok: true };
      case 'get_chat_settings': return { ok: true, retention_months: retention };
      case 'set_chat_retention': if (!(a.p_months >= 1 && a.p_months <= 60)) return { ok: false, reason: 'invalid_input' }; retention = a.p_months; return { ok: true, retention_months: retention };
      case 'chat_purge_expired': return { ok: true, removed: 0 };
      default: return undefined;
    }
  };
}
