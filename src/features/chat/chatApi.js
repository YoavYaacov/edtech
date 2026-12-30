import { supabase } from '../../lib/supabaseClient';

// Teacher-student chat (M11). Every read and write is a SECURITY DEFINER function that checks access in the database:
// a personal chat needs an active teacher-student link, a class chat needs the class owner or a current member.
export const fetchMyChats = () => supabase.rpc('my_chats');
export const fetchUnreadCount = () => supabase.rpc('my_chat_unread');
// A student's own class memberships (RLS: only their own rows), to show each course only its own class chats.
export const fetchMyClassCourses = () => supabase.from('class_students').select('class_id, course_id');
// kind 'direct' + the other person's id, or kind 'class' + a regular class id. Finds the conversation or starts it.
export const openChat = (kind, target) => supabase.rpc('open_chat', { p_kind: kind, p_target: target });
export const fetchThreadInfo = (threadId) => supabase.rpc('chat_thread_info', { p_thread_id: threadId });
// since: only messages created or changed after that moment (polling). before: older page (has_more).
export const fetchFeed = (threadId, { since = null, before = null, limit = 60 } = {}) =>
  supabase.rpc('chat_feed', { p_thread_id: threadId, p_since: since, p_before: before, p_limit: limit });
export const sendMessage = (threadId, body) => supabase.rpc('send_chat_message', { p_thread_id: threadId, p_body: body });
export const markRead = (threadId) => supabase.rpc('mark_chat_read', { p_thread_id: threadId });
export const deleteMessage = (id) => supabase.rpc('delete_chat_message', { p_message_id: id });
export const setPinned = (id, pinned) => supabase.rpc('set_chat_message_pinned', { p_message_id: id, p_pinned: pinned });
export const setMuted = (threadId, muted) => supabase.rpc('set_chat_muted', { p_thread_id: threadId, p_muted: muted });
export const setWriteBlock = (threadId, studentId, blocked) =>
  supabase.rpc('set_chat_write_block', { p_thread_id: threadId, p_student_id: studentId, p_blocked: blocked });
export const reportMessage = (id) => supabase.rpc('report_chat_message', { p_message_id: id });
export const dismissReports = (id) => supabase.rpc('dismiss_chat_reports', { p_message_id: id });
export const fetchChatSettings = () => supabase.rpc('get_chat_settings');
export const setRetention = (months) => supabase.rpc('set_chat_retention', { p_months: months });
export const purgeExpired = () => supabase.rpc('chat_purge_expired');
// M25: phone notifications can be muted per class chat (never a personal chat), each user for themselves
export const fetchNotifyState = (threadId) => supabase.rpc('chat_notify_state', { p_thread_id: threadId });
export const setNotifyMuted = (threadId, muted) => supabase.rpc('set_chat_notify', { p_thread_id: threadId, p_muted: muted });
