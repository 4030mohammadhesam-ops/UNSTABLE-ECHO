-- UNSTABLE // ECHO — durable application state
-- Run once in the Supabase SQL Editor. This creates one private JSONB row
-- matching the server's existing siteData structure (visitors/audit/comments/reports).

create table if not exists public.echo_state (
  id text primary key check (id = 'main'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.echo_state enable row level security;

-- No browser/client policies. Only the server-side service role may access this table.
revoke all on table public.echo_state from anon, authenticated;
grant all on table public.echo_state to service_role;
