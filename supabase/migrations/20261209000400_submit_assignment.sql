-- M6א — הגשת מטלה (submitted_at, allow_late_submission, טריגר, public.submit_assignment). גרסה 20261209000400.
-- הורצה בייצור 13.12.2026 ~21:25 שעון ישראל, טרנזקציה אחת, באישור מפורש של Yoav ואחרי צילום מצב (מסלול א׳). גופי שתי הפונקציות זהים (md5) לקובץ. ביטול: docs/ux/proposals/final/M6a_rollback.sql (ב־PR 36).
-- דרגת סיכון R2 (עמודות על שתי טבלאות קיימות + טריגר + פונקציית SECURITY DEFINER חדשה). דורש M5א-1 ו-M5א-2.
-- אינו משנה התנהגות חיה: העמודות והפונקציה חדשות ושום קוד קיים אינו קורא להן. אין backfill.
-- כתיבה לעמודה allow_late_submission (INSERT/UPDATE של מורה) אינה מוענקת כאן; היא תיפתח עם M5א-3 (ראו M5a3_enable_writes.sql).
-- שחזור: ראו M6a_rollback.sql.
begin;

alter table public.assignment_students add column submitted_at timestamptz;
alter table public.assignments add column allow_late_submission boolean not null default true;

-- קריאה בלבד (הענקות עמודה-עמודה בטבלאות האלה). RLS הקיים מגביל לשורות של המורה הבעלים או של התלמיד עצמו.
grant select (submitted_at) on public.assignment_students to authenticated;
grant select (allow_late_submission) on public.assignments to authenticated;

-- submitted_at בלתי ניתן לשינוי אחרי שנקבע (גם למי שמריץ כבעלים/דרך פונקציה אחרת).
create function private.assignment_students_submitted_once() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.submitted_at is not null and new.submitted_at is distinct from old.submitted_at then
    raise exception 'submitted_at is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.assignment_students_submitted_once() from public, anon, authenticated;
create trigger assignment_students_submitted_once before update of submitted_at on public.assignment_students
  for each row execute function private.assignment_students_submitted_once();

create function public.submit_assignment(p_assignment_id uuid, p_confirm_partial boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.assignments;
  v_total int; v_done int; v_at timestamptz;
begin
  if v_uid is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select a.* into v_a from public.assignments a
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where a.id = p_assignment_id and a.status in ('published', 'closed');
  if v_a.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if v_a.kind is distinct from 'submission' then return jsonb_build_object('ok', false, 'reason', 'not_a_submission'); end if;
  if v_a.status = 'closed' or v_a.closed_at is not null
     or (v_a.due_at is not null and now() > v_a.due_at and not v_a.allow_late_submission)
  then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;

  -- סדר נעילות כמו M5א-2: שורת המטלה קודם (סימון פעילות ראשונה), ואז שורת הנמען. הגשה גם בלי תשובות היא פעילות.
  update public.assignments set first_activity_at = coalesce(first_activity_at, now()) where id = p_assignment_id;
  perform 1 from public.assignment_students where assignment_id = p_assignment_id and student_id = v_uid for update;
  if exists (select 1 from public.assignment_students where assignment_id = p_assignment_id and student_id = v_uid and submitted_at is not null)
  then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;

  select count(*) into v_total from public.assignment_questions where assignment_id = p_assignment_id;
  select count(distinct q.id) into v_done from public.answers an
    join public.assignment_questions q on q.id = an.assignment_question_id
   where q.assignment_id = p_assignment_id and an.student_id = v_uid and btrim(coalesce(an.content, '')) <> '';
  if v_done < v_total and not p_confirm_partial
  then return jsonb_build_object('ok', false, 'reason', 'partial_needs_confirm', 'answered', v_done, 'total', v_total); end if;

  update public.assignment_students set submitted_at = now()
   where assignment_id = p_assignment_id and student_id = v_uid and submitted_at is null returning submitted_at into v_at;
  return jsonb_build_object('ok', true, 'submitted_at', v_at, 'answered', v_done, 'total', v_total);
end $$;
revoke all on function public.submit_assignment(uuid, boolean) from public, anon, authenticated;
grant execute on function public.submit_assignment(uuid, boolean) to authenticated;

insert into private.applied_migrations (version, name) values ('20261209000400', 'submit_assignment');
commit;
