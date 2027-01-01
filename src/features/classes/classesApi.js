import { supabase } from '../../lib/supabaseClient';

// Every call below is an RPC that re-checks permissions inside the database (or an owner-only RLS select).
// Nothing here trusts a class id coming from the browser.

// ---- student identity / joining ----
export const myIdentity = () => supabase.rpc('my_identity');
export const completeIdentity = (first, last, idNumber) =>
  supabase.rpc('complete_student_identity', { p_first: first, p_last: last, p_id: idNumber });
export const previewJoin = (token) => supabase.rpc('preview_join', { p_token: token });
export const joinClass = (token) => supabase.rpc('join_class', { p_token: token });

// ---- teacher: join links ----
export const fetchActiveJoinLink = (classId) => supabase.from('class_join_links')
  .select('id, class_id, token, expires_at, max_uses, uses, revoked_at')
  .eq('class_id', classId).is('revoked_at', null).maybeSingle();
export const createJoinLink = (classId, days, maxUses) =>
  supabase.rpc('create_join_link', { p_class_id: classId, p_days: days, p_max_uses: maxUses });
export const revokeJoinLink = (classId) => supabase.rpc('revoke_join_link', { p_class_id: classId });
export const setJoinApproval = (classId, enabled) =>
  supabase.rpc('set_class_join_approval', { p_class_id: classId, p_enabled: enabled });
export const listJoinRequests = (classId) => supabase.rpc('list_join_requests', { p_class_id: classId });
export const decideJoinRequest = (requestId, approve) =>
  supabase.rpc('decide_join_request', { p_request_id: requestId, p_approve: approve });
export const revealStudentId = (studentId) => supabase.rpc('reveal_student_id', { p_student_id: studentId });

// ---- roster (teacher) and roster-based joining ----
export const rosterAdd = (classId, rows) => supabase.rpc('roster_add', { p_class_id: classId, p_rows: rows });
export const rosterList = (classId) => supabase.rpc('roster_list', { p_class_id: classId });
export const rosterRemove = (rosterId) => supabase.rpc('roster_remove', { p_roster_id: rosterId });
export const rosterForJoin = (token) => supabase.rpc('roster_for_join', { p_token: token });
export const verifyRosterEntry = (token, rosterId, idNumber) =>
  supabase.rpc('verify_roster_entry', { p_token: token, p_roster_id: rosterId, p_id: idNumber });
export const claimRoster = (ticket) => supabase.rpc('claim_roster', { p_ticket: ticket });
// pending join, kept on the server: the verified ticket is bound to the e-mail being registered, and the signed-in
// ---- TeacherApp bridge (read-only; only the TeacherApp owner gets data, everyone else {ok:false, reason:'not_available'}) ----
export const taGroups = () => supabase.rpc('ta_groups');
export const taLinkGroup = (courseId, groupId, classId = null) =>
  supabase.rpc('ta_link_group', { p_course_id: courseId, p_group_id: groupId, p_class_id: classId });
export const taUnlink = (classId) => supabase.rpc('ta_unlink', { p_class_id: classId });
export const taPreview = (classId) => supabase.rpc('ta_preview', { p_class_id: classId });
export const taApply = (classId, decisions) => supabase.rpc('ta_apply', { p_class_id: classId, p_decisions: decisions });
export const taPending = () => supabase.rpc('ta_pending');

// student (on ANY device) finishes the join after confirming that e-mail
export const bindTicketEmail = (ticket, email) => supabase.rpc('bind_ticket_email', { p_ticket: ticket, p_email: email });
export const completePendingJoin = () => supabase.rpc('complete_pending_join');
export const joinStatus = (token) => supabase.rpc('join_status', { p_token: token });

export const joinUrl = (token, origin = typeof window !== 'undefined' ? window.location.origin : '') =>
  `${origin}/join/${token}`;

// ---- class board ----
export const fetchClassInfo = (classId) => supabase.from('classes')
  .select('id, title, course_id, kind, personal_student_id, join_requires_approval, layout, course:courses(title, programming_language)').eq('id', classId).maybeSingle();
// order of the class page cards (C4): the owner and the class's students can read it; only the owner writes it
export const fetchClassLayout = (classId) => supabase.from('classes').select('layout').eq('id', classId).maybeSingle();
export const setClassLayout = (classId, layout) => supabase.rpc('set_class_layout', { p_class_id: classId, p_layout: layout });
export const fetchTeacherClasses = () => supabase.from('classes')
  .select('id, title, course_id, kind, course:courses(title), members:class_students(student_id)')
  .order('created_at', { ascending: true });
// M12: the hidden personal class of a private student in one course; made on first open, then reused.
// {ok:true, class_id} or {ok:false, reason: 'in_class' | 'not_enrolled' | 'not_my_student'}
export const ensurePersonalClass = (courseId, studentId) =>
  supabase.rpc('ensure_personal_class', { p_course_id: courseId, p_student_id: studentId });
export const fetchMyClasses = () => supabase.rpc('my_classes');
export const listPosts = (classId) => supabase.rpc('list_class_posts', { p_class_id: classId, p_limit: 50 });
export const createPost = (classId, f) => supabase.rpc('create_class_post', {
  p_class_id: classId, p_body: f.body, p_pinned: f.pinned, p_comments_mode: f.commentsMode,
  p_lesson_id: f.lessonId || null, p_assignment_id: f.assignmentId || null,
});
export const updatePost = (postId, f) => supabase.rpc('update_class_post', {
  p_post_id: postId, p_body: f.body, p_pinned: f.pinned, p_comments_mode: f.commentsMode,
  p_lesson_id: f.lessonId || null, p_assignment_id: f.assignmentId || null,
});
// one post to several classes (C3): one copy per class, linked by a group; edit or delete all copies together
export const createPostMulti = (classIds, f) => supabase.rpc('create_class_post_multi', {
  p_class_ids: classIds, p_body: f.body, p_pinned: f.pinned, p_comments_mode: f.commentsMode,
  p_lesson_id: f.lessonId || null, p_assignment_id: f.assignmentId || null,
});
export const updatePostGroup = (groupId, f) => supabase.rpc('update_class_post_group', {
  p_group_id: groupId, p_body: f.body, p_pinned: f.pinned, p_comments_mode: f.commentsMode,
  p_lesson_id: f.lessonId || null, p_assignment_id: f.assignmentId || null,
});
export const deletePostGroup = (groupId) => supabase.rpc('delete_class_post_group', { p_group_id: groupId });
export const postGroupClasses = (postId) => supabase.rpc('post_group_classes', { p_post_id: postId });
// C5: the class owner notifies the class's current students about one post (once per student; returns how many were new)
export const notifyClassPost = (postId) => supabase.rpc('notify_class_post', { p_post_id: postId });
export const setPostFlags = (postId, pinned, commentsMode) =>
  supabase.rpc('set_class_post_flags', { p_post_id: postId, p_pinned: pinned, p_comments_mode: commentsMode });
export const deletePost = (postId) => supabase.rpc('delete_class_post', { p_post_id: postId });
export const listComments = (postId) => supabase.rpc('list_post_comments', { p_post_id: postId });
export const addComment = (postId, body) => supabase.rpc('add_post_comment', { p_post_id: postId, p_body: body });
export const deleteComment = (commentId) => supabase.rpc('delete_post_comment', { p_comment_id: commentId });

// ---- class page: assignments of ONE class (assignment_classes; owner-only RLS) and who submitted ----
// Only assignments linked to the class are shown: old assignments are not inferred backwards (D26).
export const fetchClassAssignments = async (classId) => {
  const links = await supabase.from('assignment_classes')
    .select('assignment:assignments(id, title, status, due_at, published_at, closed_at, kind, submission_required)')
    .eq('class_id', classId);
  if (links.error) return { data: null, error: links.error };
  const assignments = (links.data ?? []).map((r) => r.assignment).filter(Boolean);
  if (!assignments.length) return { data: { assignments, recipients: [] }, error: null };
  const rec = await supabase.from('assignment_students').select('assignment_id, student_id, submitted_at')
    .in('assignment_id', assignments.map((a) => a.id));
  if (rec.error) return { data: null, error: rec.error };
  return { data: { assignments, recipients: rec.data ?? [] }, error: null };
};
// personal class (M12): the private student's assignments in that course, however they were given
export const fetchPersonalAssignments = async (studentId, courseId) => {
  const rec = await supabase.from('assignment_students')
    .select('assignment_id, student_id, submitted_at, assignment:assignments(id, title, status, due_at, published_at, closed_at, kind, submission_required, course_id)')
    .eq('student_id', studentId);
  if (rec.error) return { data: null, error: rec.error };
  const rows = (rec.data ?? []).filter((r) => r.assignment && r.assignment.course_id === courseId);
  return { data: { assignments: rows.map((r) => r.assignment), recipients: rows.map(({ assignment_id, student_id, submitted_at }) => ({ assignment_id, student_id, submitted_at })) }, error: null };
};

// lessons / assignments of a subject, for linking from a post (teacher; RLS limits to their own).
// With a class: only the published assignments sent to THAT class (M16, Yoav 23.12), so a link always opens for its students.
export const fetchLinkables = async (courseId, classId = null) => {
  const [lessons, assignments] = await Promise.all([
    supabase.from('lessons').select('id, title, topics:lesson_topics(topic_id)').eq('course_id', courseId).eq('is_archived', false).order('title'),
    classId
      ? supabase.from('assignment_classes').select('assignment:assignments(id, title, status)').eq('class_id', classId)
      : supabase.from('assignments').select('id, title').eq('course_id', courseId).eq('status', 'published').order('title'),
  ]);
  const list = classId
    ? (assignments.data ?? []).map((r) => r.assignment).filter((a) => a && a.status === 'published')
      .map(({ id, title }) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title, 'he'))
    : assignments.data ?? [];
  return { data: { lessons: lessons.data ?? [], assignments: list }, error: lessons.error || assignments.error };
};

// identity backup package (owner only; ciphertext + HMAC, no plain IDs, no names)
export const identityBackupStatus = () => supabase.rpc('identity_backup_status');
export const identityBackupExport = () => supabase.rpc('identity_backup_export');
export const identityBackupImport = (pkg, apply) => supabase.rpc('identity_backup_import', { p_package: pkg, p_apply: apply });

// ---- class page: links card (C1). Owner writes; class members read. Results are { ok, reason? } ----
export const listClassLinks = (classId) => supabase.rpc('list_class_links', { p_class_id: classId });
export const addClassLink = (classId, title, url) => supabase.rpc('add_class_link', { p_class_id: classId, p_title: title, p_url: url });
export const updateClassLink = (linkId, title, url) => supabase.rpc('update_class_link', { p_link_id: linkId, p_title: title, p_url: url });
export const deleteClassLink = (linkId) => supabase.rpc('delete_class_link', { p_link_id: linkId });
export const reorderClassLinks = (classId, ids) => supabase.rpc('reorder_class_links', { p_class_id: classId, p_ids: ids });
