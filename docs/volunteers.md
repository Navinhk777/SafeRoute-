# Volunteer registration and profile management

## Setup on the integration branch

1. Check the existing SafeRoute Supabase project for the volunteer migrations in `backend/migrations`. Apply any missing prerequisites in order using SQL Editor. These are `20261212_volunteer_profiles.sql`, `20261213_volunteer_profile_email.sql` and `20261214_volunteer_location.sql`.
2. Run [20261215_volunteer_details.sql](../backend/migrations/20261215_volunteer_details.sql) once before starting this branch. It extends the existing table and preserves signup opt-ins. Do not run an older standalone create-table script. If the schema differs, inspect the existing columns before applying changes.
3. Keep the existing backend environment settings for `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` (public key) and `CORS_ORIGINS`. Configure `SAFEROUTE_ADMIN_EMAILS` with trusted reviewers. Do not commit credentials. FastAPI validates the user through Supabase Auth and scopes SQLAlchemy profile queries to that account. RLS stays enabled with direct browser table access revoked.
4. Run the FastAPI server from `backend` with `python -m uvicorn main:app --reload`. Set `VITE_BACKEND_URL` to the API origin and run `npm run dev` from `frontend/maps-prototype`.

## Test with two accounts

1. Sign in and open **Volunteer**. Register with name, phone, area and optional skills. If you opted in during signup, select **Edit profile** to fill in details.
2. Save an edit, refresh, and check the information. The account email is read-only. Pending volunteers cannot go available.
3. Use a different authorized account in a separate browser session. In **Admin**, verify the test applicant after review. Rejection removes a pending applicant from the queue. The API blocks self-review.
4. Select **Refresh status** as the volunteer. Verified profiles show Approved. Turn availability on and permit current location within Bengaluru. Check the same state in **Assistance**, refresh, and sign in again. Turning availability off clears saved matching coordinates.
5. Check that a different ordinary account sees only its own form or details.

## API and offline tests

- `GET /volunteer/me` returns the signed-in profile or `registered: false`.
- `POST /volunteer/me` creates one profile per account. Duplicate requests return 409.
- `PUT /volunteer/me` accepts only `full_name`, `phone`, `area` and optional `skills`.
- `PUT /volunteer/availability` takes a boolean `is_available` and requires coordinates only when switching on.
- The existing admin verification endpoint accepts `is_verified` and optional `reject`. Approval is derived from verification and rejection flags.

From `backend`, install the test client dependency with `python -m pip install httpx` if needed and run `python -m unittest discover -s tests -v`. Tests use isolated SQLite sessions and simulated Supabase Auth.
