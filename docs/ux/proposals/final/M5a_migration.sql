-- M5א v3 — 20261209000100_assignment_kind_and_classes
-- אטומי: קובץ ההרצה עטוף ב־begin/commit (בהרצה דרך apply_migration — טרנזקציה אחת).
begin;

-- 1) עמודות. כולן nullable וללא ברירת מחדל. NULL (בכולן) = מטלה ישנה: התנהגות נוכחית לצמיתות.
alter table public.assignments
  add column kind                text,
  add column response_mode       text,
  add column submission_required boolean,
  add column hints_enabled       boolean,
  add column hints_staged        boolean,
  add column answer_visibility   text,
  add column answer_reveal_at    timestamptz,
  add column solution_visibility text,
  add column solution_reveal_at  timestamptz,
  add column tracking_level      text;

alter table public.assignments
  add constraint assignments_kind_chk          check (kind in ('submission','guided','free')),
  add constraint assignments_response_mode_chk check (response_mode in ('progress_only','final_answer','full_solution')),
  add constraint assignments_answer_vis_chk    check (answer_visibility   in ('never','after_question_done','after_part_done','after_submission','open')),
  add constraint assignments_solution_vis_chk  check (solution_visibility in ('never','after_question_done','after_part_done','after_submission','open')),
  add constraint assignments_tracking_chk      check (tracking_level in ('full','progress','minimal')),
  -- או מטלה ישנה (הכול NULL) או מטלה מוגדרת במלואה
  add constraint assignments_axes_all_or_none_chk check (
    (kind is null and response_mode is null and submission_required is null and hints_enabled is null and hints_staged is null
       and answer_visibility is null and solution_visibility is null and tracking_level is null
       and answer_reveal_at is null and solution_reveal_at is null)
    or
    (kind is not null and response_mode is not null and submission_required is not null and hints_enabled is not null
       and hints_staged is not null and answer_visibility is not null and solution_visibility is not null
       and tracking_level is not null)),
  -- שילוב בלתי אפשרי: חשיפה "לאחר הגשה" במטלה שאין בה הגשה
  add constraint assignments_submission_vis_chk check (
    submission_required is not false
    or (answer_visibility is distinct from 'after_submission' and solution_visibility is distinct from 'after_submission')),
  -- מועד חשיפה אינו מוגדר כשהעזר סגור
  add constraint assignments_answer_at_chk   check (answer_reveal_at   is null or answer_visibility   is distinct from 'never'),
  add constraint assignments_solution_at_chk check (solution_reveal_at is null or solution_visibility is distinct from 'never');

-- 2) הענקות ברמת עמודה (כמו שאר העמודות בטבלה). owner_id/status/course_id נשארים לא ניתנים לעדכון.
grant select (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
grant insert (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
grant update (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;

-- 3) נעילת הגדרות הליבה לאחר תחילת פעילות תלמיד (לא לאחר פרסום).
--    פעילות = שורה ב־answers (שמירת טיוטה/הקלדה/הגשה; הגשות הן ילדים של answers) או שורה ב־question_reveals (רמז/פתרון).
--    כניסה למסך וקריאה בלבד אינן כותבות שורה ולכן אינן פעילות. סימון התקדמות (M6א) יישמר ב־answers ויכוסה אוטומטית.
create function private.assignment_has_activity(p_assignment_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.answers an join public.assignment_questions q on q.id = an.assignment_question_id
                 where q.assignment_id = p_assignment_id)
      or exists (select 1 from public.question_reveals r join public.assignment_questions q on q.id = r.assignment_question_id
                 where q.assignment_id = p_assignment_id);
$$;

create function private.assignments_guard_core() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.kind is distinct from old.kind
      or new.response_mode is distinct from old.response_mode
      or new.submission_required is distinct from old.submission_required
      or new.tracking_level is distinct from old.tracking_level)
     and private.assignment_has_activity(old.id) then
    raise exception 'Core assignment settings are locked once students have started' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger assignments_guard_core before update on public.assignments
  for each row execute function private.assignments_guard_core();

-- 4) מניעת תחרות (תלמיד מתחיל בדיוק כשהמורה משנה): כל פעילות ראשונה נועלת את שורת המטלה ב־FOR SHARE.
--    עדכון המורה מחזיק נעילת שורה; פעילות שממתינה תמשיך רק אחרי ה־commit ותעבוד מול ההגדרות החדשות,
--    ועדכון שממתין לפעילות יראה אותה ויידחה. נעילות SHARE תואמות זו לזו — תלמידים לא חוסמים זה את זה.
create function private.lock_assignment_for_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.assignments a
   where a.id = (select q.assignment_id from public.assignment_questions q where q.id = new.assignment_question_id)
   for share;
  return new;
end $$;
create trigger answers_lock_assignment before insert on public.answers
  for each row execute function private.lock_assignment_for_activity();
create trigger question_reveals_lock_assignment before insert on public.question_reveals
  for each row execute function private.lock_assignment_for_activity();

revoke all on function private.assignment_has_activity(uuid), private.assignments_guard_core(),
                       private.lock_assignment_for_activity() from public, anon, authenticated;

-- 5) שיוך מטלה לכיתות (תצוגה וסיכום בלבד — אינו מעניק גישה; הגישה נשארת assignment_students)
create table public.assignment_classes (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  class_id      uuid not null references public.classes(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (assignment_id, class_id)
);
create index assignment_classes_class_idx on public.assignment_classes (class_id);
alter table public.assignment_classes enable row level security;
revoke all on public.assignment_classes from public, anon, authenticated;
grant select, insert, delete on public.assignment_classes to authenticated;

create policy "assignment_classes: owner reads" on public.assignment_classes
  for select to authenticated using (private.owns_assignment(assignment_id));
create policy "assignment_classes: owner links own class of same course" on public.assignment_classes
  for insert to authenticated with check (
    private.owns_assignment(assignment_classes.assignment_id)
    and exists (select 1 from public.classes c join public.assignments a on a.id = assignment_classes.assignment_id
                where c.id = assignment_classes.class_id and c.course_id = a.course_id and c.owner_id = (select auth.uid())));
create policy "assignment_classes: owner unlinks" on public.assignment_classes
  for delete to authenticated using (private.owns_assignment(assignment_id));

insert into private.applied_migrations (version, name) values ('20261209000100', 'assignment_kind_and_classes');
commit;
