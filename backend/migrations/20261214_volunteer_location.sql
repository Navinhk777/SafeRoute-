-- Store a volunteer's current coordinates only while they are available.
-- The application clears these values when availability is switched off.
alter table public.volunteer_profiles
    add column if not exists latitude double precision,
    add column if not exists longitude double precision;

