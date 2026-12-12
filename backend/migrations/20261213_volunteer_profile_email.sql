-- Add the signup email to volunteer profiles so admins can identify and contact applicants.
alter table public.volunteer_profiles
    add column if not exists email text;

