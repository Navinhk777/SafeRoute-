-- Optional volunteer registration.
-- A profile is created only when a user explicitly opts in during signup.
-- New profiles are unavailable and unverified by default.
create table if not exists public.volunteer_profiles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    is_available boolean not null default false,
    is_verified boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists volunteer_profiles_eligible_idx
    on public.volunteer_profiles (is_available, is_verified)
    where is_available = true and is_verified = true;

alter table public.volunteer_profiles enable row level security;
revoke all on table public.volunteer_profiles from anon, authenticated;
