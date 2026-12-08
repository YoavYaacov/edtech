-- STUB: 20260929000100_ai_runs.sql is not in the repo; columns copied from the live schema (read-only query).
create table public.ai_runs (id uuid primary key default gen_random_uuid(), teacher_id uuid not null, submission_id uuid not null, provider text not null, model text not null, prompt_version text not null, input_hash text not null, status text not null, latency_ms int, structured_result jsonb, error_message text, teacher_action text, created_at timestamptz not null default now());
alter table public.ai_runs enable row level security;
insert into private.applied_migrations (version, name) values ('20260929000100','ai_runs');
