# SafeRoute backend

## Local setup

1. Add `SUPABASE_URL` and the project's public anon/publishable key from
   `.env.example` to the existing `backend/.env`. Never use a Supabase
   service-role key here.
2. Keep the existing `DATABASE_URL` in that file.
3. Set `CORS_ORIGINS` to comma-separated, exact frontend origins. The local
   Vite origins are the defaults; add the deployed frontend URL in Render's
   environment settings when that URL is known.
4. From this directory, install dependencies and start the API:

   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\python.exe -m uvicorn main:app --reload
   ```

## Assistance tracking setup

Before using the Assistance page, run [`migrations/20261212_assistance_tracking.sql`](migrations/20261212_assistance_tracking.sql)
and [`migrations/20261214_assistance_request_expiry.sql`](migrations/20261214_assistance_request_expiry.sql)
once in the Supabase project's SQL Editor. These create and update the database
table used by the feature. The backend requires a signed-in SafeRoute account for all
assistance endpoints; demo mode cannot create or accept requests.

Open assistance requests expire as unsuccessful after 10 minutes without
acceptance. Set `ASSISTANCE_REQUEST_TTL_MINUTES` to change the response window;
the backend checks expiry every 30 seconds and when listing requests, and rejects
late volunteer acceptances.
Verified, available volunteers can opt in to browser SOS notifications in the
Assistance page. SafeRoute checks for requests while signed in and open; alerts
include the request message, approximate distance, and response time. Exact
requester coordinates remain private until a volunteer accepts.

The requester shares their current coordinates when creating a request.
Accepting a request shares the volunteer's name and phone with that requester.
The volunteer's live location is shared only after they press **Share my live
location (consent)**, and can be stopped at any time. Completing, cancelling,
or marking a request unsuccessful clears the volunteer location.

Swagger UI is available at `http://127.0.0.1:8000/docs`.

## API endpoints

- `POST /auth/register` and `POST /auth/login`: Supabase Auth email/password
  flows. Signup may require email confirmation depending on Supabase settings.
- `POST /safety-reports/`: save a community report (severity 1–5).
- `GET /safety-reports/types`: return the canonical report type codes and
  labels for the frontend form.
- `GET /safety-reports/?skip=0&limit=100`: list saved reports.
- `POST /safety-reports/from-photo`: assess an uploaded JPG, PNG, or WEBP
  photo and save an anonymous report containing the assessment summary.
- `POST /score-route`: score latitude/longitude route points. It accepts the
  existing optional `reports` array for compatibility; when omitted, it reads
  reports from the database.
- `POST /assess-dark-spot`: assess an uploaded JPG, PNG, or WEBP photo. Images
  are processed in memory and are not saved by this endpoint.
- `POST /assistance/`, `GET /assistance/open`, and `GET /assistance/mine`:
  create and view requests for signed-in users.
- `POST /assistance/{id}/accept`, `PUT /assistance/{id}/location`,
  `POST /assistance/{id}/complete`, `POST /assistance/{id}/unsuccessful`, and
  `POST /assistance/{id}/cancel`: accept requests, share consented location,
  and update the request status.

Safety reports are anonymous, accept severity 1–5, use report type codes from
`GET /safety-reports/types`, and are restricted to an approximate Bengaluru
coordinate bounding box. The `other` report type requires a description. Report
submission endpoints allow up to five requests per client IP per minute per
backend process. For multi-worker or multi-instance
production deployments, replace this in-memory limit with shared storage such as
Redis.

Set `VITE_BACKEND_URL` in the frontend environment if the API is not running at
`http://localhost:8000`.
