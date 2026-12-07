# SafeRoute backend

## Local setup

1. Add `SUPABASE_URL` and the project's public anon/publishable key from
   `.env.example` to the existing `backend/.env`. Never use a Supabase
   service-role key here.
2. Keep the existing `DATABASE_URL` in that file.
3. From this directory, install dependencies and start the API:

   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\python.exe -m uvicorn main:app --reload
   ```

Swagger UI is available at `http://127.0.0.1:8000/docs`.

## API endpoints

- `POST /auth/register` and `POST /auth/login`: Supabase Auth email/password
  flows. Signup may require email confirmation depending on Supabase settings.
- `POST /safety-reports/`: save a community report (severity 1–5).
- `GET /safety-reports/?skip=0&limit=100`: list saved reports.
- `POST /score-route`: score latitude/longitude route points. It accepts the
  existing optional `reports` array for compatibility; when omitted, it reads
  reports from the database.
- `POST /assess-dark-spot`: assess an uploaded JPG, PNG, or WEBP photo. Images
  are processed in memory and are not saved by this endpoint.

Set `VITE_BACKEND_URL` in the frontend environment if the API is not running at
`http://localhost:8000`.
