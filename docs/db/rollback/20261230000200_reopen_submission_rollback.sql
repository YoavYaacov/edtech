-- Rollback of 20261230000200_reopen_submission (M22).
-- Restores the trigger function exactly as in 20261209000400 and drops the teacher's function.
-- Submissions that were reopened stay reopened (their rows are ordinary data: NULL submitted_at, draft answers).
begin;

create or replace function private.assignment_students_submitted_once() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.submitted_at is not null and new.submitted_at is distinct from old.submitted_at then
    raise exception 'submitted_at is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.assignment_students_submitted_once() from public, anon, authenticated;

drop function if exists public.reopen_submission(uuid, uuid);

delete from private.applied_migrations where version = '20261230000200';

commit;
