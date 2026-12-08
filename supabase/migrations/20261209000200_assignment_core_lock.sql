-- M5א-2 — נעילת הגדרות הליבה מרגע הפעילות הראשונה (סימון קבוע first_activity_at). נוגע בתהליכי כתיבה חיים: answers, question_reveals.
-- גרסה 20261209000200. דורש M5א-1.
begin;

alter table public.assignments add column first_activity_at timestamptz;
grant select (first_activity_at) on public.assignments to authenticated;   -- אין הענקת כתיבה: רק הטריגר שלמטה (SECURITY DEFINER) כותב

-- נעילה: מרגע שנקבע first_activity_at, ארבע הגדרות הליבה לא משתנות — גם אם הרשומות נמחקו אחר כך.
create function private.assignments_guard_core() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.first_activity_at is not null
     and (new.kind is distinct from old.kind
          or new.response_mode is distinct from old.response_mode
          or new.submission_required is distinct from old.submission_required
          or new.tracking_level is distinct from old.tracking_level) then
    raise exception 'Core assignment settings are locked once students have started' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger assignments_guard_core before update on public.assignments
  for each row execute function private.assignments_guard_core();

-- סימון פעילות ראשונה. AFTER INSERT (אחרי בדיקות RLS, כך שניסיון דחוי לא מסמן). רק מטלות חדשות (kind לא NULL):
-- מטלות ישנות לא נכתבות כלל, והתנהגותן נשמרת במדויק. העדכון נועל את שורת המטלה עד סיום הטרנזקציה של התלמיד,
-- ולכן עדכון ליבה של המורה שמתחיל בו־זמנית מחכה, ואז רואה את הסימון ונדחה (ולהפך: עדכון מורה שכבר החל — התלמיד ממתין).
create function private.mark_first_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.assignments a set first_activity_at = now()
    from public.assignment_questions q
   where q.id = new.assignment_question_id and a.id = q.assignment_id
     and a.first_activity_at is null and a.kind is not null;
  return null;
end $$;
revoke all on function private.assignments_guard_core(), private.mark_first_activity() from public, anon, authenticated;
create trigger answers_mark_activity          after insert on public.answers
  for each row execute function private.mark_first_activity();
create trigger question_reveals_mark_activity after insert on public.question_reveals
  for each row execute function private.mark_first_activity();

insert into private.applied_migrations (version, name) values ('20261209000200', 'assignment_core_lock');
commit;
