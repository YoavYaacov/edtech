import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabaseClient';
import { useLiveConnection, useLiveRefresh, useLiveTopics } from './live';

// The signed-in shell's live channels (M20): the user's own channel, plus every class a student belongs to, or every
// regular class a teacher owns. A teacher's private-student pages add their personal class while open (useLiveTopics).
// When a student joins or leaves a class ('classes' on their own channel) the list is read again.
async function fetchMyLiveClasses(role, userId) {
  if (role === 'teacher') {
    const { data, error } = await supabase.from('classes').select('id').eq('owner_id', userId).eq('kind', 'class');
    return error || !Array.isArray(data) ? [] : data.map((r) => r.id);
  }
  const { data, error } = await supabase.from('class_students').select('class_id').eq('student_id', userId);
  return error || !Array.isArray(data) ? [] : data.map((r) => r.class_id);
}

export function useLiveBridge(profile) {
  const userId = profile?.id ?? null;
  const role = profile?.role ?? null;
  const [classIds, setClassIds] = useState([]);
  const load = useCallback(() => {
    if (!userId || !supabase) return;
    Promise.resolve(fetchMyLiveClasses(role, userId)).then(setClassIds, () => {});
  }, [userId, role]);
  useEffect(() => { load(); }, [load]);
  useLiveConnection(Boolean(userId));
  useLiveTopics(userId ? [`u:${userId}`, ...classIds.map((id) => `c:${id}`)] : []);
  useLiveRefresh(['classes'], load);
}
