-- Run once in the Supabase SQL Editor before deploying the updated backend.
alter table public.assistance_requests
    add column if not exists expires_at timestamptz;

-- Existing open requests get the same response window, measured from creation.
update public.assistance_requests
set expires_at = created_at + interval '10 minutes'
where expires_at is null;

alter table public.assistance_requests
    alter column expires_at set default (now() + interval '10 minutes'),
    alter column expires_at set not null;

create index if not exists assistance_requests_open_expiry_idx
    on public.assistance_requests (expires_at)
    where status = 'open';
