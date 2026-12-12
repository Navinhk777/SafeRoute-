-- Run once in the Supabase SQL Editor before starting the updated backend.
create table if not exists public.assistance_requests (
    id bigserial primary key,
    requester_id uuid not null references auth.users(id) on delete cascade,
    requester_message text not null default 'I need assistance',
    latitude double precision not null check (latitude between 12.70 and 13.20),
    longitude double precision not null check (longitude between 77.30 and 77.90),
    status text not null default 'open'
        check (status in ('open', 'accepted', 'completed', 'cancelled', 'unsuccessful')),
    accepted_volunteer_id uuid references auth.users(id) on delete set null,
    volunteer_name varchar(80),
    volunteer_phone varchar(24),
    volunteer_location_shared boolean not null default false,
    volunteer_latitude double precision,
    volunteer_longitude double precision,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint volunteer_location_pair check (
        (volunteer_latitude is null and volunteer_longitude is null)
        or (volunteer_latitude is not null and volunteer_longitude is not null)
    ),
    constraint volunteer_location_consent check (
        volunteer_location_shared
        or (volunteer_latitude is null and volunteer_longitude is null)
    ),
    constraint volunteer_location_bengaluru check (
        volunteer_latitude is null
        or (volunteer_latitude between 12.70 and 13.20
            and volunteer_longitude between 77.30 and 77.90)
    )
);

create index if not exists assistance_requests_open_created_idx
    on public.assistance_requests (created_at)
    where status = 'open';
create index if not exists assistance_requests_requester_idx
    on public.assistance_requests (requester_id, created_at desc);
create index if not exists assistance_requests_volunteer_idx
    on public.assistance_requests (accepted_volunteer_id, created_at desc);

-- Access is through the authenticated FastAPI service using DATABASE_URL.
-- Do not expose this table through the Supabase anon/authenticated REST roles.
alter table public.assistance_requests enable row level security;
revoke all on table public.assistance_requests from anon, authenticated;
