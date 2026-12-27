-- Additive migration for GHS 50 Agent Account Activation
-- Safe to run multiple times (idempotent)

alter table public.agent_stores add column if not exists is_activated boolean not null default false;
alter table public.agent_stores add column if not exists activation_reference text;
alter table public.agent_stores add column if not exists activated_at timestamptz;

-- Keep existing stores created before this migration active
update public.agent_stores
set is_activated = true,
    activated_at = coalesce(activated_at, created_at, now())
where is_activated = false and created_at < now() - interval '1 minute';
