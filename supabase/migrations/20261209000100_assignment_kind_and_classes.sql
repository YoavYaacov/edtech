-- M5א-1 — תשתית תוספתית: עמודות, אילוצים, הענקות קריאה בלבד, שמירת סיווג, assignment_classes + RLS
-- גרסה 20261209000100. אינו משנה אף תהליך כתיבה קיים. אין הענקת כתיבה לעמודות החדשות (ראו M5א-3).
begin;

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
  add constraint assignments_axes_all_or_none_chk check (
    (kind is null and response_mode is null and submission_required is null and hints_enabled is null and hints_staged is null
       and answer_visibility is null and solution_visibility is null and tracking_level is null
       and answer_reveal_at is null and solution_reveal_at is null)
    or
    (kind is not null and response_mode is not null and submission_required is not null and hints_enabled is not null
       and hints_staged is not null and answer_visibility is not null and solution_visibility is not null
       and tracking_level is not null)),
  add constraint assignments_submission_vis_chk check (
    submission_required is not false
    or (answer_visibility is distinct from 'after_submission' and solution_visibility is distinct from 'after_submission')),
  add constraint assignments_answer_at_chk   check (answer_reveal_at   is null or answer_visibility   is distinct from 'never'),
  add constraint assignments_solution_at_chk check (solution_reveal_at is null or solution_visibility is distinct from 'never');

-- קריאה בלבד. אין INSERT/UPDATE לעמודות החדשות עד M5א-3 (הפעלה), כדי שלא ייווצרו מטלות חדשות לפני שהאכיפה מוכנה.
grant select (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;

-- שמירת הסיווג: אין מעבר ממטלה ישנה (kind NULL) למטלה חדשה, ולהפך. מעבר בין שלושת הסוגים החדשים מותר (כפוף לנעילה ב-M5א-2).
-- נורה רק כש-kind מופיע ב-SET, ולכן אינו נוגע בעדכוני כותרת/הוראות/מועד של הקוד החי.
create function private.assignments_guard_kind_class() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (old.kind is null) is distinct from (new.kind is null) then
    raise exception 'An assignment cannot move between the legacy and the new model' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.assignments_guard_kind_class() from public, anon, authenticated;
create trigger assignments_guard_kind_class before update of kind on public.assignments
  for each row execute function private.assignments_guard_kind_class();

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
