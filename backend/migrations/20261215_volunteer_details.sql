-- Run after the signup, email and location migrations. Existing opt-ins can
-- complete their contact details later without losing verification or location.
begin;
alter table public.volunteer_profiles
    add column full_name varchar(80) check (length(btrim(full_name)) >= 2),
    add column phone varchar(16) check (phone ~ '^[+]?[0-9]{7,15}$'),
    add column area varchar(80) check (length(btrim(area)) >= 2),
    add column skills varchar(300),
    add column is_rejected boolean not null default false,
    add constraint volunteer_review_consistent check (not (is_verified and is_rejected));

-- FastAPI validates Supabase Auth and uses the team's trusted DATABASE_URL.
-- No direct client access to private contact details or location.
alter table public.volunteer_profiles enable row level security;
revoke all on public.volunteer_profiles from public, anon, authenticated;
commit;
